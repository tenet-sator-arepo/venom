Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$QuoteMarks = '[' + (-join ([char[]](0x22, 0x27, 0x2018, 0x2019, 0x201C, 0x201D))) + ']'

$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing, System.Windows.Forms

Add-Type -Path (Join-Path $PSScriptRoot 'VenomNative.cs'), (Join-Path $PSScriptRoot 'VenomEyes.cs') -ReferencedAssemblies System.Drawing

$Automation = [System.Windows.Automation.AutomationElement]
$TreeScope = [System.Windows.Automation.TreeScope]
$ControlType = [System.Windows.Automation.ControlType]

$WorkRoot = Join-Path $env:LOCALAPPDATA 'VENOM\work'
$PowerShellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$OutputLimit = 16000
$StreamLimit = 200000
$PictureWidth = 1280
$PictureLimit = 1900000
$MarkLimit = 60
$FewMarks = 12
$TypeLimit = 2000
$PasteFrom = 80
$WholePath = '^"?([A-Za-z]:\\|\\\\)[^<>:"|?*\r\n]+\.\w{1,8}"?$'

$Apps = [ordered]@{
    notepad  = @{ Title = 'Notepad'; Words = @('notepad'); Processes = @('notepad'); Classes = @() }
    explorer = @{ Title = 'File Explorer'; Words = @('file explorer', 'explorer', 'files', 'windows explorer', 'folder'); Processes = @('explorer'); Classes = @('CabinetWClass') }
    chrome   = @{ Title = 'Chrome'; Words = @('chrome', 'google chrome', 'browser'); Processes = @('chrome'); Classes = @('Chrome_WidgetWin_1') }
}

$KnownFolders = @{
    'desktop'   = 'shell:Desktop'
    'documents' = 'shell:Personal'
    'downloads' = 'shell:Downloads'
    'pictures'  = 'shell:My Pictures'
    'music'     = 'shell:My Music'
    'videos'    = 'shell:My Video'
}

function Send-Line([hashtable]$Message) {
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $Message -Compress -Depth 8))
    [Console]::Out.Flush()
}

function Get-Arg($Request, [string]$Name) {
    $property = $Request.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

function New-Result([bool]$Ok, [string]$Detail, [hashtable]$Data = @{}) {
    return @{ Ok = $Ok; Detail = $Detail; Data = $Data }
}

function Get-ChromePath {
    foreach ($key in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe')) {
        $item = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
        if ($null -ne $item) {
            $path = [string]$item.'(default)'
            if ($path -and (Test-Path -LiteralPath $path)) { return $path }
        }
    }
    return $null
}

function Get-DefaultValue([string]$Path) {
    $item = Get-ItemProperty -LiteralPath $Path -ErrorAction SilentlyContinue
    if ($null -eq $item) { return '' }
    $value = $item.PSObject.Properties['(default)']
    if ($null -eq $value) { return '' }
    return ([string]$value.Value).Trim()
}

function Get-Browsers {
    $list = New-Object System.Collections.ArrayList
    $seen = @{}
    foreach ($root in @('HKCU:\SOFTWARE\Clients\StartMenuInternet', 'HKLM:\SOFTWARE\Clients\StartMenuInternet', 'HKLM:\SOFTWARE\WOW6432Node\Clients\StartMenuInternet')) {
        foreach ($entry in @(Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
            $name = Get-DefaultValue $entry.PSPath
            $command = Get-DefaultValue "$($entry.PSPath)\shell\open\command"
            if ($name.Length -eq 0 -or $command.Length -eq 0) { continue }
            $path = if ($command -match '^"([^"]+)"') { $Matches[1] } else { ($command -split '\s+')[0] }
            $path = [Environment]::ExpandEnvironmentVariables($path)
            if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or $seen.ContainsKey($path.ToLowerInvariant())) { continue }
            $seen[$path.ToLowerInvariant()] = $true
            [void]$list.Add([pscustomobject]@{ Name = $name; Plain = (ConvertTo-Plain $name); Path = $path; Process = [IO.Path]::GetFileNameWithoutExtension($path) })
        }
    }
    return $list.ToArray()
}

function Get-Python {
    foreach ($name in @('python', 'py')) {
        $found = @(Get-Command $name -CommandType Application -All -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike '*\WindowsApps\*' })
        if ($found.Length -gt 0) {
            $prefix = @()
            if ($name -eq 'py') { $prefix = @('-3') }
            return @{ Path = $found[0].Source; Prefix = $prefix }
        }
    }
    return $null
}

$ChromePath = Get-ChromePath
$Python = Get-Python

function New-ReadCache([object[]]$Properties) {
    $cache = New-Object System.Windows.Automation.CacheRequest
    foreach ($property in $Properties) { $cache.Add($property) }
    return $cache
}

$TopCache = New-ReadCache @($Automation::NameProperty, $Automation::ClassNameProperty, $Automation::ProcessIdProperty, $Automation::NativeWindowHandleProperty)
$TabCache = New-ReadCache @($Automation::NameProperty, $Automation::ControlTypeProperty)

function Get-TopWindows {
    $names = @{}
    foreach ($process in [System.Diagnostics.Process]::GetProcesses()) {
        $names[$process.Id] = $process.ProcessName.ToLowerInvariant()
        $process.Dispose()
    }
    $active = $TopCache.Activate()
    try { $children = $Automation::RootElement.FindAll($TreeScope::Children, [System.Windows.Automation.Condition]::TrueCondition) }
    finally { $active.Dispose() }
    foreach ($element in $children) {
        try {
            $current = $element.Cached
            [pscustomobject]@{
                Handle  = [long]$current.NativeWindowHandle
                Process = $names[$current.ProcessId]
                Name    = [string]$current.Name
                Class   = [string]$current.ClassName
                Element = $element
            }
        }
        catch { }
    }
}

$ShellClasses = @('Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Progman', 'WorkerW', 'tooltips_class32', 'NotifyIconOverflowWindow')

function Get-WindowAt([long]$Handle) {
    try {
        $element = $Automation::FromHandle([IntPtr]$Handle)
        $current = $element.Current
        $process = Get-Process -Id $current.ProcessId -ErrorAction Stop
        return [pscustomobject]@{ Handle = $Handle; Process = $process.ProcessName.ToLowerInvariant(); Name = [string]$current.Name; Class = [string]$current.ClassName; Element = $element }
    }
    catch { return $null }
}

function Test-AppWindow($App, $Window) {
    if ($ShellClasses -contains $Window.Class) { return $false }
    if ($App.Processes.Length -gt 0 -and $App.Processes -notcontains $Window.Process) { return $false }
    if ($App.Classes.Length -gt 0 -and $App.Classes -notcontains $Window.Class) { return $false }
    return $Window.Handle -ne 0
}

function ConvertTo-Plain([string]$Text) {
    return (($Text.ToLowerInvariant() -replace $QuoteMarks, '' -replace '[^\p{L}\p{N}]+', ' ').Trim())
}

$Browsers = @(Get-Browsers)

function Get-BrowserData([string]$Path) {
    $application = Split-Path -Parent $Path
    if ((Split-Path -Leaf $application) -ne 'Application') { return $null }
    $product = Split-Path -Parent $application
    $vendor = Split-Path -Parent $product
    $data = Join-Path $env:LOCALAPPDATA (Join-Path (Split-Path -Leaf $vendor) (Join-Path (Split-Path -Leaf $product) 'User Data'))
    if (Test-Path -LiteralPath (Join-Path $data 'Local State') -PathType Leaf) { return $data }
    return $null
}

function Get-Profiles([string]$Path) {
    $data = Get-BrowserData $Path
    if ($null -eq $data) { return @() }
    try { $state = Get-Content -LiteralPath (Join-Path $data 'Local State') -Raw -Encoding UTF8 | ConvertFrom-Json }
    catch { return @() }
    $node = Get-Arg $state 'profile'
    if ($null -eq $node) { return @() }
    $cache = Get-Arg $node 'info_cache'
    if ($null -eq $cache) { return @() }
    $list = New-Object System.Collections.ArrayList
    foreach ($entry in $cache.PSObject.Properties) {
        $name = ([string](Get-Arg $entry.Value 'name')).Trim()
        $person = ([string](Get-Arg $entry.Value 'gaia_name')).Trim()
        $mail = ([string](Get-Arg $entry.Value 'user_name')).Trim()
        [void]$list.Add([pscustomobject]@{ Folder = $entry.Name; Name = $name; Person = $person; Mail = $mail; Plain = (ConvertTo-Plain "$name $person $mail") })
    }
    return @($list.ToArray() | Sort-Object Name)
}

$ProfileKeepMs = 30000
$ProfileClock = [System.Diagnostics.Stopwatch]::StartNew()
$script:Profiles = @{}
$script:Opened = @{}

function Get-KnownProfiles([string]$Process) {
    $known = $script:Profiles[$Process]
    $now = $ProfileClock.ElapsedMilliseconds
    if ($null -ne $known -and $now - $known.At -le $ProfileKeepMs) { return $known.List }
    $path = if ($Process -eq 'chrome') { $ChromePath } else { $Browsers | Where-Object { $_.Process -eq $Process } | Select-Object -First 1 -ExpandProperty Path }
    $list = @(if ($path) { Get-Profiles $path })
    $script:Profiles[$Process] = @{ List = $list; At = $now }
    return $list
}

function Get-WindowProfile($Window) {
    try {
        $profiles = @(Get-KnownProfiles $Window.Process)
        if ($profiles.Length -eq 0) { return $null }
        $identity = [Venom.Hands]::Identity($Window.Handle)
        $own = @()
        if ($identity -match '\.UserData\.([^.]+)$') {
            $folder = $Matches[1]
            $own = @($profiles | Where-Object { ($_.Folder -replace '[^A-Za-z0-9]', '') -eq $folder })
        }
        elseif ($script:Opened.ContainsKey([long]$Window.Handle)) {
            $folder = $script:Opened[[long]$Window.Handle]
            $own = @($profiles | Where-Object { $_.Folder -eq $folder })
        }
        elseif ($identity.Length -gt 0 -and $identity -notlike '*_crx_*') {
            $own = @($profiles | Where-Object { $_.Folder -eq 'Default' })
        }
        if ($own.Length -ne 1) { return $null }
        $words = Get-ProfileWords $own[0]
        if ($words.Length -gt 120) { $words = $words.Substring(0, 120) }
        return $words
    }
    catch { return $null }
}

function Get-ProfileWords($Entry) {
    $about = @(@($Entry.Person, $Entry.Mail) | Where-Object { $_.Length -gt 0 -and $_ -ne $Entry.Name })
    if ($about.Length -eq 0) { return "'$($Entry.Name)'" }
    return "'$($Entry.Name)' ($($about -join ', '))"
}

function Find-Profile($Profiles, [string]$Wanted) {
    $plain = ConvertTo-Plain $Wanted
    if ($plain.Length -eq 0) { return @() }
    $fields = @('Name', 'Person', 'Mail')
    foreach ($field in $fields) {
        $exact = @($Profiles | Where-Object { (ConvertTo-Plain $_.$field) -eq $plain })
        if ($exact.Length -gt 0) { return $exact }
    }
    $words = @($plain -split ' ' | Where-Object { $_ })
    $tied = @()
    foreach ($field in @($fields + 'Plain')) {
        $best = @(Get-BestProfiles $Profiles $words $field)
        if ($best.Length -eq 1) { return $best }
        if ($tied.Length -eq 0) { $tied = $best }
    }
    return $tied
}

function Get-BestProfiles($Profiles, [string[]]$Words, [string]$Field) {
    $scored = @(foreach ($candidate in $Profiles) {
            $own = @((ConvertTo-Plain $candidate.$Field) -split ' ')
            $hits = @($Words | Where-Object { $own -contains $_ }).Length
            if ($hits -gt 0) { [pscustomobject]@{ Profile = $candidate; Hits = $hits } }
        })
    if ($scored.Length -eq 0) { return @() }
    $best = ($scored | Measure-Object -Property Hits -Maximum).Maximum
    return @($scored | Where-Object { $_.Hits -eq $best } | ForEach-Object { $_.Profile })
}

function Get-BrowserStart($App, [string]$Path, $Request, [string[]]$Front) {
    $wanted = ([string](Get-Arg $Request 'profile')).Trim()
    $open = Get-Arg $Request 'open'
    $address = 'about:blank'
    if ($null -ne $open) {
        $address = Resolve-WebAddress ([string]$open)
        if ($null -eq $address) { return @{ Problem = "'$open' is not a web address I can open." } }
    }
    $profiles = @(Get-Profiles $Path)
    $listed = ($profiles | ForEach-Object { Get-ProfileWords $_ }) -join ', '
    if ($wanted.Length -gt 0) {
        $found = @(Find-Profile $profiles $wanted)
        if ($found.Length -ne 1) {
            if ($profiles.Length -eq 0) { return @{ Problem = "I could not read the profiles of $($App.Title), so I opened nothing." } }
            return @{ Problem = "'$wanted' does not match exactly one profile of $($App.Title), so I opened nothing. Its profiles are: $listed." }
        }
        $chosen = $found[0]
        $arguments = @($Front + @("--profile-directory=$(Quote $chosen.Folder)", '--new-window', (Quote $address))) -join ' '
        return @{ Arguments = $arguments; Profile = $chosen; Picker = $false; Listed = $listed; Names = @($profiles | ForEach-Object { $_.Name }) }
    }
    if ($profiles.Length -gt 1) {
        $arguments = @($Front + @('--profile-directory="Guest Profile"')) -join ' '
        return @{ Arguments = $arguments; Profile = $null; Picker = $true; Listed = $listed; Address = $address; Names = @($profiles | ForEach-Object { $_.Name }) }
    }
    $arguments = @($Front + @('--new-window', (Quote $address))) -join ' '
    return @{ Arguments = $arguments; Profile = $null; Picker = $false; Listed = $listed; Names = @($profiles | ForEach-Object { $_.Name }) }
}

function Find-DesktopApp([string]$Wanted) {
    $words = @($Wanted -split ' ' | Where-Object { $_ })
    $kinds = @('.lnk', '.url', '.exe', '.appref-ms')
    $folders = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory')) | Where-Object { $_ } | Sort-Object -Unique
    $files = @(foreach ($folder in $folders) { Get-ChildItem -LiteralPath $folder -File -ErrorAction SilentlyContinue | Where-Object { $kinds -contains $_.Extension.ToLowerInvariant() } })
    $exact = @($files | Where-Object { (ConvertTo-Plain $_.BaseName) -eq $Wanted })
    if ($exact.Length -gt 0) { return $exact }
    return @($files | Where-Object {
            $nameWords = @((ConvertTo-Plain $_.BaseName) -split ' ')
            @($words | Where-Object { $nameWords -notcontains $_ }).Length -eq 0
        })
}

$script:StartApps = $null

function Get-StartApps([bool]$Fresh) {
    if ($Fresh -or $null -eq $script:StartApps) {
        $shell = New-Object -ComObject Shell.Application
        $list = New-Object System.Collections.ArrayList
        foreach ($item in $shell.NameSpace('shell:AppsFolder').Items()) {
            $name = [string]$item.Name
            $id = [string]$item.Path
            if ($name.Trim().Length -gt 0 -and $id.Trim().Length -gt 0) {
                [void]$list.Add([pscustomobject]@{ Name = $name.Trim(); Id = $id; Plain = (ConvertTo-Plain $name) })
            }
        }
        $script:StartApps = $list.ToArray()
    }
    return $script:StartApps
}

function Find-StartApp([string]$Wanted, [bool]$Fresh) {
    $all = @(Get-StartApps $Fresh)
    $exact = @($all | Where-Object { $_.Plain -eq $Wanted })
    if ($exact.Length -gt 0) { return $exact[0] }
    $words = @($Wanted -split ' ' | Where-Object { $_ })
    $partial = @($all | Where-Object {
            $nameWords = @($_.Plain -split ' ')
            @($words | Where-Object { $nameWords -notcontains $_ }).Length -eq 0
        })
    return $partial
}

function Resolve-App([string]$Name) {
    $wanted = ConvertTo-Plain ($Name -replace '^\s*the\s+', '' -replace '\s+app\s*$', '')
    if ($wanted.Length -eq 0) { return @{ Problem = 'I was not told which app to open.' } }
    foreach ($key in $Apps.Keys) {
        if ($key -eq 'chrome' -and $null -eq $ChromePath) { continue }
        if ($Apps[$key].Words -contains $wanted) { return @{ Key = $key; App = $Apps[$key]; Id = $null } }
    }
    $words = @($wanted -split ' ' | Where-Object { $_ })
    foreach ($browser in $Browsers) {
        $nameWords = @($browser.Plain -split ' ')
        if ($browser.Plain -eq $wanted -or @($words | Where-Object { $nameWords -notcontains $_ }).Length -eq 0) {
            $app = @{ Title = $browser.Name; Words = @(); Processes = @($browser.Process); Classes = @() }
            return @{ Key = 'browser'; App = $app; Id = $null; Path = $browser.Path }
        }
    }
    $found = @(Find-StartApp $wanted $false)
    if ($found.Length -eq 0) { $found = @(Find-StartApp $wanted $true) }
    if ($found.Length -eq 1) {
        $app = @{ Title = $found[0].Name; Words = @(); Processes = @(); Classes = @() }
        return @{ Key = 'start'; App = $app; Id = $found[0].Id }
    }
    if ($found.Length -gt 1) {
        $names = @($found | Select-Object -First 4 | ForEach-Object { $_.Name }) -join ', '
        return @{ Problem = "More than one app matches '$Name' ($names), so I opened nothing." }
    }
    $shortcuts = @(Find-DesktopApp $wanted)
    if ($shortcuts.Length -eq 1) {
        $app = @{ Title = $shortcuts[0].BaseName; Words = @(); Processes = @(); Classes = @() }
        return @{ Key = 'shortcut'; App = $app; Id = $null; Path = $shortcuts[0].FullName }
    }
    if ($shortcuts.Length -gt 1) {
        $names = @($shortcuts | Select-Object -First 4 | ForEach-Object { $_.BaseName }) -join ', '
        return @{ Problem = "More than one desktop shortcut matches '$Name' ($names), so I opened nothing." }
    }
    return @{ Problem = "I could not find an app called '$Name' in the Start menu or on the desktop, so I opened nothing. Look for it the way a person would: on the taskbar, or press win and type its name." }
}

function Resolve-Folder([string]$Open) {
    $wanted = ($Open.ToLowerInvariant() -replace '^\s*(my|the)\s+', '' -replace '\s+folder\s*$', '').Trim()
    if ($KnownFolders.ContainsKey($wanted)) {
        $shell = New-Object -ComObject Shell.Application
        return $shell.NameSpace($KnownFolders[$wanted]).Self.Path
    }
    $expanded = [Environment]::ExpandEnvironmentVariables($Open)
    if ([IO.Path]::IsPathRooted($expanded) -and (Test-Path -LiteralPath $expanded -PathType Container)) { return $expanded }
    return $null
}

function Resolve-WebAddress([string]$Open) {
    $expanded = [Environment]::ExpandEnvironmentVariables($Open.Trim())
    if ([IO.Path]::IsPathRooted($expanded) -and (Test-Path -LiteralPath $expanded -PathType Leaf)) { return ([Uri]$expanded).AbsoluteUri }
    if ($expanded -match '^https?://[^\s]+$') { return $expanded }
    if ($expanded -match '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(/[^\s]*)?$') { return "https://$expanded" }
    return $null
}

function Quote([string]$Value) {
    return '"' + $Value + '"'
}

function Wait-AppWindow($App, [hashtable]$Before, [long]$FrontBefore, [int]$TimeoutMs) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($clock.ElapsedMilliseconds -lt $TimeoutMs) {
        $windows = @(Get-TopWindows | Where-Object { Test-AppWindow $App $_ })
        $fresh = @($windows | Where-Object { -not $Before.ContainsKey($_.Handle) })
        if ($fresh.Length -gt 0) { return @{ Window = $fresh[0]; Reused = $false } }
        if ($clock.ElapsedMilliseconds -gt 2500) {
            $front = [Venom.Hands]::Foreground()
            $reused = @($windows | Where-Object { $_.Handle -eq $front -and ($_.Handle -ne $FrontBefore -or $Before[$_.Handle] -ne $_.Name) })
            if ($reused.Length -gt 0) { return @{ Window = $reused[0]; Reused = $true } }
        }
        Start-Sleep -Milliseconds 200
    }
    return $null
}

function Wait-Ready($Window, [int]$TimeoutMs) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($clock.ElapsedMilliseconds -lt $TimeoutMs) {
        try {
            $current = $Window.Element.Current
            if ($current.IsEnabled -and -not $current.IsOffscreen -and $current.Name.Trim().Length -gt 0) { return [string]$current.Name }
        }
        catch { }
        Start-Sleep -Milliseconds 150
    }
    return $null
}

$Picker = $null

function Close-Picker([long]$Keep) {
    $window = $script:Picker
    $script:Picker = $null
    if ($window.Handle -eq $Keep -or -not [Venom.Hands]::Exists($window.Handle)) { return }
    try {
        $pattern = $null
        if ($window.Element.TryGetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) { $pattern.Close() }
    }
    catch { }
}

function Expand-Window($Window) {
    try {
        $pattern = $null
        if (-not $Window.Element.TryGetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) { return $false }
        $current = $pattern.Current
        if ($current.WindowVisualState -eq [System.Windows.Automation.WindowVisualState]::Maximized) { return $true }
        if (-not $current.CanMaximize) { return $false }
        $pattern.SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Maximized)
        [void][Venom.Hands]::Calm(400, 2500, [long[]]@())
        return $true
    }
    catch { return $false }
}

function Invoke-OpenApp($Request) {
    $handle = Get-Arg $Request 'window'
    if ($null -ne $handle) { return Invoke-BringForward ([long]$handle) }
    $requested = [string](Get-Arg $Request 'app')
    $open = Get-Arg $Request 'open'
    $resolved = Resolve-App $requested
    if ($resolved.ContainsKey('Problem')) { return New-Result $false $resolved.Problem }
    $key = $resolved.Key
    $app = $resolved.App
    $arguments = $null
    $browser = $null
    $timeout = 20000
    switch ($key) {
        'notepad' {
            $file = 'notepad.exe'
            if ($null -ne $open) {
                $path = [Environment]::ExpandEnvironmentVariables([string]$open)
                if (-not [IO.Path]::IsPathRooted($path)) { return New-Result $false "Notepad needs a full file path, and '$open' is not one." }
                $arguments = Quote $path
            }
        }
        'explorer' {
            $file = 'explorer.exe'
            if ($null -ne $open) {
                $folder = Resolve-Folder ([string]$open)
                if ($null -eq $folder) { return New-Result $false "I could not find the folder '$open'." }
                $arguments = Quote $folder
            }
        }
        'chrome' {
            $file = $ChromePath
            $browser = Get-BrowserStart $app $file $Request @('--force-renderer-accessibility')
            if ($browser.ContainsKey('Problem')) { return New-Result $false $browser.Problem }
            $arguments = $browser.Arguments
        }
        'browser' {
            $file = $resolved.Path
            $browser = Get-BrowserStart $app $file $Request @()
            if ($browser.ContainsKey('Problem')) { return New-Result $false $browser.Problem }
            $arguments = $browser.Arguments
        }
        'shortcut' {
            if ($null -ne $open) { return New-Result $false "I can open $($app.Title) from its desktop shortcut, but not with '$open' in it." }
            $file = $resolved.Path
            $timeout = 30000
        }
        'start' {
            if ($null -ne $open) { return New-Result $false "I can open a file, folder or web address only with Notepad, File Explorer or a web browser so far, so I did not open $($app.Title)." }
            $file = 'explorer.exe'
            $arguments = Quote "shell:AppsFolder\$($resolved.Id)"
            $timeout = 30000
        }
    }
    $before = @{}
    foreach ($window in @(Get-TopWindows | Where-Object { Test-AppWindow $app $_ })) { $before[$window.Handle] = $window.Name }
    $frontBefore = [Venom.Hands]::Foreground()
    if ($null -eq $arguments) { Start-Process -FilePath $file | Out-Null }
    else { Start-Process -FilePath $file -ArgumentList $arguments | Out-Null }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $found = $null
    $title = $null
    while ($clock.ElapsedMilliseconds -lt $timeout) {
        $found = Wait-AppWindow $app $before $frontBefore ([int]($timeout - $clock.ElapsedMilliseconds))
        if ($null -eq $found) { break }
        $title = Wait-Ready $found.Window 8000
        Start-Sleep -Milliseconds 700
        if ($null -ne $title -and [Venom.Hands]::Exists($found.Window.Handle)) { break }
        $before[$found.Window.Handle] = $found.Window.Name
        $found = $null
    }
    if ($null -eq $found) { return New-Result $false "$($app.Title) did not show a window within $([int]($timeout / 1000)) seconds." }
    if ($null -eq $title) { return New-Result $false "$($app.Title) opened a window, but it never became ready." }
    if ($null -ne $browser) {
        if ($browser.Picker) { $script:Picker = $found.Window }
        elseif ($null -ne $script:Picker) {
            Close-Picker $found.Window.Handle
        }
    }
    $filled = Expand-Window $found.Window
    $focused = [Venom.Hands]::Focus($found.Window.Handle)
    $data = @{ window = $found.Window.Handle; title = $title; app = $key; reused = $found.Reused; focused = $focused; filled = $filled }
    $how = if ($found.Reused) { "I used the $($app.Title) window that was already open" } else { "$($app.Title) is open and ready" }
    if ($null -ne $browser) {
        $data['picker'] = $browser.Picker
        $data['profiles'] = [string[]]@($browser.Names)
        if ($null -ne $browser.Profile) {
            $data['profile'] = $browser.Profile.Name
            $script:Opened[[long]$found.Window.Handle] = $browser.Profile.Folder
            return New-Result $true "$($app.Title) is open on the profile $(Get-ProfileWords $browser.Profile): $title." $data
        }
        if ($browser.Picker) {
            $then = if ($browser.Address -ne 'about:blank') { " Once that profile is open, go to $($browser.Address)." } else { '' }
            return New-Result $true "$($app.Title) is showing its profile picker, because it has more than one profile: $($browser.Listed). When the user names the account in any way, open $($app.Title) again with profile set to their words, never guess a tile; click a tile only when they describe its picture.$then" $data
        }
    }
    return New-Result $true "${how}: $title." $data
}

function Resolve-Window($Request) {
    $handle = Get-Arg $Request 'window'
    $windows = @(Get-TopWindows)
    if ($null -ne $handle) {
        $match = @($windows | Where-Object { $_.Handle -eq [long]$handle })
        if ($match.Length -eq 0) { throw 'The window VENOM opened for this task is closed.' }
        return $match[0]
    }
    $title = [string](Get-Arg $Request 'title')
    $needle = ($title.ToLowerInvariant() -replace '^\s*the\s+', '' -replace '\s+window\s*$', '').Trim()
    if ($needle.Length -eq 0) { throw 'I was not told which window to use.' }
    $match = @($windows | Where-Object { $_.Name.ToLowerInvariant().Contains($needle) })
    $front = [Venom.Hands]::Foreground()
    $inFront = @($match | Where-Object { $_.Handle -eq $front })
    if ($inFront.Length -eq 1) { return $inFront[0] }
    if ($match.Length -eq 1) { return $match[0] }
    if ($match.Length -eq 0) { throw "I could not find a window called '$title'." }
    throw "I found $($match.Length) windows called '$title', so I did nothing."
}

function Test-PasswordFocus {
    try {
        $focused = $Automation::FocusedElement
        return ($null -ne $focused -and $focused.Current.IsPassword)
    }
    catch { return $false }
}

function Read-FocusedText {
    try {
        $element = $Automation::FocusedElement
        if ($null -eq $element) { return $null }
        try { return [string]$element.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(-1) } catch { }
        try { return [string]$element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value } catch { }
    }
    catch { }
    return $null
}

function ConvertTo-Lines([string]$Text) {
    return ($Text -replace "`r`n", "`n" -replace "`r", "`n")
}

function Save-Clipboard {
    try {
        $now = [System.Windows.Forms.Clipboard]::GetDataObject()
        if ($null -eq $now) { return $null }
        $kept = New-Object System.Windows.Forms.DataObject
        $any = $false
        foreach ($format in $now.GetFormats($false)) {
            try {
                $value = $now.GetData($format, $false)
                if ($null -ne $value) { $kept.SetData($format, $false, $value); $any = $true }
            }
            catch { }
        }
        if ($any) { return $kept }
    }
    catch { }
    return $null
}

function Restore-Clipboard($Kept) {
    try {
        if ($null -eq $Kept) { [System.Windows.Forms.Clipboard]::Clear() }
        else { [System.Windows.Forms.Clipboard]::SetDataObject($Kept, $true, 5, 100) }
    }
    catch { }
}

function Send-Paste([long]$Handle, [string]$Text) {
    $kept = Save-Clipboard
    try {
        $data = New-Object System.Windows.Forms.DataObject
        $data.SetText(((ConvertTo-Lines $Text) -replace "`n", "`r`n"))
        [System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 5, 100)
        if (-not [Venom.Hands]::Chord($Handle, [int[]]@(0x11, 0x56))) { return $false }
        Start-Sleep -Milliseconds 500
        return $true
    }
    catch { return $false }
    finally { Restore-Clipboard $kept }
}

function Send-Text([long]$Handle, [string]$Text) {
    if (Test-PasswordFocus) { return @{ Done = 0; Password = $true } }
    if ($Text.Length -ge $PasteFrom -and (Send-Paste $Handle $Text)) { return @{ Done = $Text.Length; Password = $false } }
    $done = 0
    while ($done -lt $Text.Length) {
        if (Test-PasswordFocus) { return @{ Done = $done; Password = $true } }
        $chunk = $Text.Substring($done, [Math]::Min(32, $Text.Length - $done))
        $typed = [Venom.Hands]::Type($Handle, $chunk, 10)
        $done += $typed
        if ($typed -lt $chunk.Length) { return @{ Done = $done; Password = $false } }
    }
    return @{ Done = $done; Password = $false }
}

function Invoke-TypeText($Request) {
    $window = Resolve-Window $Request
    $text = [string](Get-Arg $Request 'text')
    $title = $window.Name
    if (-not [Venom.Hands]::Focus($window.Handle)) { return New-Result $false "I could not bring '$title' to the front, so I typed nothing." }
    Start-Sleep -Milliseconds 200
    $sent = Send-Text $window.Handle $text
    $done = $sent.Done
    if ($sent.Password) { return New-Result $false "The place to type in '$title' is a password box, and VENOM never types passwords. Typed $done of $($text.Length) characters." @{ typed = $done } }
    if ($done -lt $text.Length) { return New-Result $false "'$title' lost focus, so I stopped after $done of $($text.Length) characters." @{ typed = $done } }
    Start-Sleep -Milliseconds 300
    $after = Read-FocusedText
    if ($null -eq $after) {
        return New-Result $true "Typed $($text.Length) characters into '$title'. This window does not let me read its text, so I could not check it." @{ typed = $done; window = $window.Handle; verified = 'unreadable' }
    }
    $wanted = (ConvertTo-Lines $text).TrimEnd("`n")
    $arrived = ConvertTo-Lines $after
    if ($arrived.Contains($wanted)) {
        return New-Result $true "Typed $($text.Length) characters into '$title' and checked that they arrived." @{ typed = $done; window = $window.Handle; verified = 'match' }
    }
    $tail = if ($arrived.Length -gt 300) { $arrived.Substring($arrived.Length - 300) } else { $arrived }
    return New-Result $false "I typed $($text.Length) characters into '$title', but what arrived is different, so this step is not done." @{ typed = $done; window = $window.Handle; verified = 'different'; arrived = $tail }
}

function ConvertTo-Label([string]$Text) {
    $label = $Text.ToLowerInvariant() -replace $QuoteMarks, ''
    $label = $label -replace '^\s*the\s+', ''
    $label = $label -replace '\s+(button|link|menu|tab|item|option|icon|box)\s*$', ''
    return (($label -replace '[^\p{L}\p{N}]+', ' ').Trim())
}

$ClickableTypes = @(
    $ControlType::Button, $ControlType::Hyperlink, $ControlType::MenuItem, $ControlType::TabItem,
    $ControlType::ListItem, $ControlType::CheckBox, $ControlType::RadioButton, $ControlType::SplitButton,
    $ControlType::TreeItem, $ControlType::DataItem
)
$ClickableConditions = [System.Windows.Automation.Condition[]]@(
    $ClickableTypes | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition -ArgumentList $Automation::ControlTypeProperty, $_ }
)
$ClickableCondition = New-Object System.Windows.Automation.OrCondition -ArgumentList (, $ClickableConditions)

function Find-Clickable($Window, [string]$Needle) {
    $words = @($Needle -split ' ' | Where-Object { $_ })
    $exact = New-Object System.Collections.ArrayList
    $partial = New-Object System.Collections.ArrayList
    foreach ($element in $Window.Element.FindAll($TreeScope::Descendants, $ClickableCondition)) {
        try {
            $current = $element.Current
            if (-not $current.IsEnabled -or $current.IsOffscreen) { continue }
            $name = ConvertTo-Label $current.Name
            if ($name.Length -eq 0) { continue }
            if ($name -eq $Needle) { [void]$exact.Add($element); continue }
            $nameWords = @($name -split ' ')
            if (@($words | Where-Object { $nameWords -notcontains $_ }).Length -eq 0) { [void]$partial.Add($element) }
        }
        catch { }
    }
    if ($exact.Count -gt 0) { return $exact.ToArray() }
    return $partial.ToArray()
}

function Test-Showing($Element) {
    $point = New-Object System.Windows.Point
    if (-not $Element.TryGetClickablePoint([ref]$point)) { return $false }
    try { $hit = $Automation::FromPoint($point) } catch { return $false }
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    for ($depth = 0; $null -ne $hit -and $depth -lt 12; $depth++) {
        if ([System.Windows.Automation.Automation]::Compare($hit, $Element)) { return $true }
        $hit = $walker.GetParent($hit)
    }
    return $false
}

function Invoke-Click($Request) {
    $window = Resolve-Window $Request
    $on = [string](Get-Arg $Request 'on')
    $needle = ConvertTo-Label $on
    $title = $window.Name
    if ($needle.Length -eq 0) { return New-Result $false 'I was not told what to click.' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $found = @()
    while ($clock.ElapsedMilliseconds -lt 10000) {
        $found = @(Find-Clickable $window $needle)
        if ($found.Length -gt 0) { break }
        Start-Sleep -Milliseconds 300
    }
    if ($found.Length -eq 0) { return New-Result $false "I could not find '$on' in '$title' within 10 seconds, so I clicked nothing." }
    if (-not [Venom.Hands]::Focus($window.Handle)) { return New-Result $false "I could not bring '$title' to the front, so I clicked nothing." }
    if ($found.Length -gt 1) {
        $matching = $found.Length
        Start-Sleep -Milliseconds 150
        $found = @($found | Where-Object { Test-Showing $_ })
        if ($found.Length -eq 0) { return New-Result $false "I found $matching things matching '$on' in '$title', but none of them is showing on the screen, so I clicked nothing." }
        if ($found.Length -gt 1) { return New-Result $false "I found $($found.Length) things matching '$on' showing in '$title', so I clicked nothing." }
    }
    $element = $found[0]
    $name = $element.Current.Name
    try { $element.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch { }
    Start-Sleep -Milliseconds 150
    $point = New-Object System.Windows.Point
    if ($element.TryGetClickablePoint([ref]$point) -and [Venom.Hands]::ClickAt($window.Handle, [int]$point.X, [int]$point.Y)) {
        return New-Result $true "Clicked '$name' in '$title'." @{ window = $window.Handle }
    }
    try {
        $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        return New-Result $true "Pressed '$name' in '$title'." @{ window = $window.Handle }
    }
    catch { return New-Result $false "I found '$name' in '$title', but something was covering it, so I clicked nothing." }
}

function Get-WorkFolder([string]$Task, [bool]$Low) {
    if ($Task -notmatch '^[A-Za-z0-9-]{1,64}$') { throw 'The task name is not safe for a folder.' }
    $folder = Join-Path $WorkRoot $Task
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    if ($Low) {
        & icacls.exe $folder /setintegritylevel '(OI)(CI)low' | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Windows would not lock the work folder for scripts.' }
        foreach ($inner in @('.tmp', '.appdata\Roaming', '.appdata\Local')) { New-Item -ItemType Directory -Force -Path (Join-Path $folder $inner) | Out-Null }
    }
    return $folder
}

function Invoke-Screenshot($Request) {
    $folder = Get-WorkFolder ([string](Get-Arg $Request 'task')) $false
    $handle = Get-Arg $Request 'window'
    $title = 'the whole screen'
    $target = [long]0
    if ($null -ne $handle) {
        $window = Resolve-Window $Request
        if (-not [Venom.Hands]::Focus($window.Handle)) { return New-Result $false "I could not bring '$($window.Name)' to the front, so I took no screenshot." }
        $target = $window.Handle
        $title = "'$($window.Name)'"
        Start-Sleep -Milliseconds 250
    }
    $path = Join-Path $folder ('screenshot-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.png')
    $size = [Venom.Hands]::Capture($target, $path)
    return New-Result $true "Took a screenshot of $title ($size)." @{ path = $path; size = $size }
}

function New-SandboxEnvironment([string]$Folder) {
    $keep = @(
        'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'OS', 'NUMBER_OF_PROCESSORS',
        'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION',
        'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData', 'CommonProgramFiles',
        'CommonProgramFiles(x86)', 'CommonProgramW6432', 'PUBLIC', 'USERNAME', 'USERDOMAIN',
        'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'COMPUTERNAME'
    )
    $variables = @{}
    foreach ($name in $keep) {
        $value = [Environment]::GetEnvironmentVariable($name, 'Process')
        if ($value) { $variables[$name] = $value }
    }
    $paths = @([Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';' | Where-Object { $_ })
    if ($null -ne $Python) { $paths = @(Split-Path -Parent $Python.Path) + $paths }
    $variables['Path'] = $paths -join ';'
    $variables['PSModulePath'] = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
    $variables['TEMP'] = Join-Path $Folder '.tmp'
    $variables['TMP'] = Join-Path $Folder '.tmp'
    $variables['APPDATA'] = Join-Path $Folder '.appdata\Roaming'
    $variables['LOCALAPPDATA'] = Join-Path $Folder '.appdata\Local'
    $variables['PYTHONIOENCODING'] = 'utf-8'
    $variables['PYTHONUTF8'] = '1'
    $variables['PYTHONDONTWRITEBYTECODE'] = '1'
    $lines = $variables.GetEnumerator() | Sort-Object -Property Name | ForEach-Object { "$($_.Name)=$($_.Value)" }
    return ($lines -join "`0") + "`0"
}

function Read-NewOutput($State) {
    if ($null -eq $State.Stream) {
        if (-not (Test-Path -LiteralPath $State.Path)) { return '' }
        $State.Stream = New-Object IO.FileStream -ArgumentList $State.Path, ([IO.FileMode]::Open), ([IO.FileAccess]::Read), ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
    }
    $buffer = New-Object byte[] 65536
    $text = New-Object Text.StringBuilder
    while (($count = $State.Stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
        $chars = New-Object char[] ($State.Decoder.GetCharCount($buffer, 0, $count))
        $made = $State.Decoder.GetChars($buffer, 0, $count, $chars, 0)
        [void]$text.Append($chars, 0, $made)
    }
    return $text.ToString()
}

function Send-Output([string]$Id, $State, [string]$Text) {
    if ($Text.Length -eq 0) { return }
    $State.Tail = $State.Tail + $Text
    if ($State.Tail.Length -gt $OutputLimit) { $State.Tail = $State.Tail.Substring($State.Tail.Length - $OutputLimit) }
    $room = $StreamLimit - $State.Streamed
    if ($room -le 0) { return }
    $piece = if ($Text.Length -gt $room) { $Text.Substring(0, $room) + "`n[VENOM: the rest of the output is not shown live]`n" } else { $Text }
    $State.Streamed += $piece.Length
    for ($start = 0; $start -lt $piece.Length; $start += 4000) {
        Send-Line @{ type = 'output'; id = $Id; text = $piece.Substring($start, [Math]::Min(4000, $piece.Length - $start)) }
    }
}

function Invoke-RunScript([string]$Id, $Request) {
    $language = [string](Get-Arg $Request 'language')
    $code = [string](Get-Arg $Request 'code')
    $timeout = [int](Get-Arg $Request 'timeout_seconds')
    if ($timeout -lt 1 -or $timeout -gt 300) { $timeout = 300 }
    $folder = Get-WorkFolder ([string](Get-Arg $Request 'task')) $true
    $log = Join-Path $folder 'output.log'
    Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
    switch ($language) {
        'powershell' {
            $script = Join-Path $folder 'script.ps1'
            [IO.File]::WriteAllText($script, $code, (New-Object Text.UTF8Encoding $true))
            $launcher = '$ErrorActionPreference = ''Stop''; $ProgressPreference = ''SilentlyContinue''; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; $Error.Clear(); try { & ''.\script.ps1'' *>&1 | Out-String -Stream -Width 4096 } catch { [Console]::Out.WriteLine(($_ | Out-String -Width 4096).TrimEnd()); exit 1 }; $hidden = @($Error | ForEach-Object { $_.Exception.Message } | Select-Object -Unique); if ($hidden.Count -gt 0) { $hidden | ForEach-Object { [Console]::Out.WriteLine(''VENOM saw an error: '' + $_) }; exit 5 }; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }'
            $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($launcher))
            $command = "$(Quote $PowerShellPath) -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -OutputFormat Text -EncodedCommand $encoded"
        }
        'python' {
            if ($null -eq $Python) { return New-Result $false 'Python is not installed on this computer, so the script did not run.' }
            $script = Join-Path $folder 'script.py'
            [IO.File]::WriteAllText($script, $code, $utf8)
            $command = (@(Quote $Python.Path) + $Python.Prefix + @('-I', '-u', (Quote $script))) -join ' '
        }
        default { return New-Result $false "VENOM cannot run $language scripts." }
    }
    $line = "$(Quote $env:ComSpec) /d /s /c `"$command 1> $(Quote $log) 2>&1`""
    $process = [Venom.Hands]::StartLow($line, $folder, (New-SandboxEnvironment $folder))
    $state = @{ Path = $log; Stream = $null; Decoder = $utf8.GetDecoder(); Tail = ''; Streamed = 0 }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $timedOut = $false
    try {
        while (-not $process.WaitExit(150)) {
            Send-Output $Id $state (Read-NewOutput $state)
            if ($clock.Elapsed.TotalSeconds -ge $timeout) {
                $process.Kill()
                $timedOut = $true
                [void]$process.WaitExit(5000)
                break
            }
        }
        Start-Sleep -Milliseconds 100
        Send-Output $Id $state (Read-NewOutput $state)
        $exit = $process.ExitCode
    }
    finally {
        if ($null -ne $state.Stream) { $state.Stream.Dispose() }
        $process.Dispose()
    }
    $refused = $state.Tail -match 'Access to the path .* is denied|Access is denied|UnauthorizedAccess|PermissionError|\[Errno 13\]'
    $note = if ($refused) { " Windows refused a change outside VENOM's work folder." } else { '' }
    $data = @{ exit_code = $exit; output = $state.Tail; refused_outside = [bool]$refused; folder = $folder; seconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1) }
    if ($timedOut) { return New-Result $false "The script ran longer than $timeout seconds, so I stopped it.$note" $data }
    if ($refused) { return New-Result $false "Windows refused a change outside VENOM's work folder, so this step is not done." $data }
    if ($exit -ne 0) { return New-Result $false "The script ran into an error (exit code $exit), so this step is not done." $data }
    return New-Result $true 'The script finished.' $data
}

$MarkKinds = @{
    'Button' = 'button'; 'SplitButton' = 'button'; 'Hyperlink' = 'link'; 'Edit' = 'box'; 'Document' = 'box'
    'ComboBox' = 'list'; 'List' = 'list'; 'CheckBox' = 'check'; 'RadioButton' = 'check'; 'ListItem' = 'item'
    'TreeItem' = 'item'; 'DataItem' = 'item'; 'TabItem' = 'tab'; 'MenuItem' = 'menu'
}
$MarkRanks = @{ 'box' = 0; 'button' = 1; 'tab' = 1; 'menu' = 1; 'check' = 1; 'list' = 1; 'link' = 2; 'item' = 2 }
$MarkConditions = [System.Windows.Automation.Condition[]]@(
    $MarkKinds.Keys | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition -ArgumentList $Automation::ControlTypeProperty, $ControlType::$_ }
)
$MarkCondition = New-Object System.Windows.Automation.AndCondition -ArgumentList (, [System.Windows.Automation.Condition[]]@(
        (New-Object System.Windows.Automation.OrCondition -ArgumentList (, $MarkConditions)),
        (New-Object System.Windows.Automation.PropertyCondition -ArgumentList $Automation::IsOffscreenProperty, $false)
    ))
$ReadOnlyProperty = [System.Windows.Automation.ValuePattern]::IsReadOnlyProperty
$script:Woken = @{}

$GreyedLimit = 20
$script:Greyed = @()
$script:OwnWindows = @()

function New-MarkCache {
    $cache = New-Object System.Windows.Automation.CacheRequest
    foreach ($property in @(
            $Automation::NameProperty, $Automation::ControlTypeProperty, $Automation::BoundingRectangleProperty,
            $Automation::IsEnabledProperty, $Automation::IsPasswordProperty, $Automation::HasKeyboardFocusProperty,
            $Automation::IsValuePatternAvailableProperty, $Automation::IsTextPatternAvailableProperty, $ReadOnlyProperty
        )) { $cache.Add($property) }
    $cache.AutomationElementMode = [System.Windows.Automation.AutomationElementMode]::None
    return $cache
}

function Get-Cached($Element, $Property) {
    return $Element.GetCachedPropertyValue($Property, $true)
}

function Test-Editable([string]$Type, $Element) {
    $readOnly = Get-Cached $Element $ReadOnlyProperty
    $hasValue = (Get-Cached $Element $Automation::IsValuePatternAvailableProperty) -eq $true
    $writable = $hasValue -and $readOnly -eq $false
    switch ($Type) {
        'Edit' { return ($readOnly -ne $true) }
        'Document' { return ($writable -or (-not $hasValue -and (Get-Cached $Element $Automation::HasKeyboardFocusProperty) -eq $true -and (Get-Cached $Element $Automation::IsTextPatternAvailableProperty) -eq $true)) }
        'ComboBox' { return $writable }
    }
    return $false
}

function Get-Marks($Window, [double]$Scale, [int]$Width, [int]$Height) {
    $cache = New-MarkCache
    $active = $cache.Activate()
    try { $found = $Window.Element.FindAll($TreeScope::Descendants, $MarkCondition) }
    finally { $active.Dispose() }
    $seen = @{}
    $marks = New-Object System.Collections.ArrayList
    $greyed = New-Object System.Collections.ArrayList
    foreach ($element in $found) {
        try {
            $cached = $element.Cached
            if (-not $cached.IsEnabled) {
                $asleep = ([string]$cached.Name -replace '\s+', ' ').Trim()
                $sort = $MarkKinds[($cached.ControlType.ProgrammaticName -replace '^ControlType\.', '')]
                if (@('button', 'menu', 'tab') -contains $sort -and $asleep.Length -gt 1 -and $asleep.Length -le 120 -and $greyed.Count -lt $GreyedLimit -and $greyed -notcontains $asleep) { [void]$greyed.Add($asleep) }
                continue
            }
            $type = $cached.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            $kind = $MarkKinds[$type]
            if ($null -eq $kind) { continue }
            $rect = $cached.BoundingRectangle
            if ($rect.IsEmpty -or $rect.Width -lt 4 -or $rect.Height -lt 4) { continue }
            $left = [Math]::Max(0, [int][Math]::Floor($rect.Left * $Scale))
            $top = [Math]::Max(0, [int][Math]::Floor($rect.Top * $Scale))
            $right = [Math]::Min($Width, [int][Math]::Ceiling($rect.Right * $Scale))
            $bottom = [Math]::Min($Height, [int][Math]::Ceiling($rect.Bottom * $Scale))
            if ($right - $left -lt 3 -or $bottom - $top -lt 3) { continue }
            $editable = Test-Editable $type $element
            if ($type -eq 'Document' -and -not $editable) { continue }
            $name = ([string]$cached.Name -replace '\s+', ' ').Trim()
            if ($name.Length -gt 120) { $name = $name.Substring(0, 117) + '...' }
            $focus = [bool]$cached.HasKeyboardFocus
            if ($name.Length -eq 0 -and -not $editable -and -not $focus) { continue }
            $key = "$left,$top,$right,$bottom,$name"
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true
            $rank = if ($editable -or $focus) { 0 } else { $MarkRanks[$kind] }
            if ($editable) { $kind = 'box' }
            [void]$marks.Add([pscustomobject]@{
                    Rank = $rank; Kind = $kind; Name = $name; Editable = $editable; Line = ($editable -and $type -ne 'Document')
                    Password = [bool]$cached.IsPassword; Focused = $focus
                    X = $left; Y = $top; W = $right - $left; H = $bottom - $top; Row = [int][Math]::Floor($top / 12)
                })
        }
        catch { }
    }
    $script:Greyed = $greyed.ToArray()
    $chosen = @($marks | Sort-Object -Property Rank, Row, X | Select-Object -First $MarkLimit | Sort-Object -Property Row, X)
    return $chosen
}

$LastOpen = @()
$OpenLimit = 15

$TabLimit = 20
$TabBudgetMs = 1200
$TabFreshMs = 250
$TabKeepMs = 30000
$script:Tabs = @{}
$TabClock = [System.Diagnostics.Stopwatch]::StartNew()

function Get-Tabs($Element, [System.Diagnostics.Stopwatch]$Clock, [int]$Budget) {
    $found = New-Object System.Collections.ArrayList
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $level = @($Element)
    for ($depth = 0; $depth -lt 8 -and $level.Length -gt 0 -and $found.Count -lt $TabLimit; $depth++) {
        $next = New-Object System.Collections.ArrayList
        foreach ($parent in $level) {
            if ($Clock.ElapsedMilliseconds -gt $Budget) { return $found.ToArray() }
            try { $child = $walker.GetFirstChild($parent, $TabCache) } catch { $child = $null }
            while ($null -ne $child) {
                try {
                    $type = $child.Cached.ControlType.Id
                    if ($type -eq $ControlType::TabItem.Id) {
                        $name = ([string]$child.Cached.Name -replace '\s+', ' ').Trim()
                        if ($name.Length -gt 120) { $name = $name.Substring(0, 117) + '...' }
                        if ($name.Length -gt 0 -and $found.Count -lt $TabLimit) { [void]$found.Add($name) }
                    }
                    elseif ($type -ne $ControlType::Document.Id) { [void]$next.Add($child) }
                    $child = $walker.GetNextSibling($child, $TabCache)
                }
                catch { $child = $null }
            }
        }
        $level = $next.ToArray()
    }
    return $found.ToArray()
}

function Get-KnownTabs($Window, [string]$Title, [System.Diagnostics.Stopwatch]$Clock) {
    $key = [long]$Window.Handle
    $known = $script:Tabs[$key]
    $now = $TabClock.ElapsedMilliseconds
    if ($null -ne $known -and $known.Title -eq $Title -and $now - $known.At -le $TabKeepMs) { return $known.Tabs }
    $budget = if ($null -eq $known) { $TabBudgetMs } else { $TabFreshMs }
    if ($null -ne $known -and $Clock.ElapsedMilliseconds -gt $budget) { return $known.Tabs }
    $tabs = @(Get-Tabs $Window.Element $Clock $budget)
    $script:Tabs[$key] = @{ Title = $Title; Tabs = $tabs; At = $now }
    return $tabs
}

function Get-OpenWindows($Tops, [long[]]$Own) {
    $found = New-Object System.Collections.ArrayList
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    foreach ($window in $Tops) {
        if ($found.Count -ge $OpenLimit) { break }
        if ($Own -contains $window.Handle -or $ShellClasses -contains $window.Class -or $window.Process -eq 'searchhost') { continue }
        $title = ([string]$window.Name -replace '\s+', ' ').Trim()
        if ($title.Length -eq 0) { continue }
        if ($title.Length -gt 300) { $title = $title.Substring(0, 297) + '...' }
        $app = [string]$window.Process
        if ($app.Length -gt 120) { $app = $app.Substring(0, 120) }
        $tabs = @(Get-KnownTabs $window $title $clock)
        [void]$found.Add([pscustomobject]@{ Handle = $window.Handle; App = $app; Title = $title; Tabs = $tabs; Profile = (Get-WindowProfile $window); Window = $window })
    }
    return $found.ToArray()
}

function Invoke-BringForward([long]$Handle) {
    $entry = @($script:LastOpen | Where-Object { $_.Handle -eq $Handle }) | Select-Object -First 1
    if ($null -eq $entry) { return New-Result $false 'That window was not in the list on my last look. Look again and choose from the list.' }
    if (-not [Venom.Hands]::Exists($entry.Handle)) { return New-Result $false "'$($entry.Title)' was closed since my last look." }
    try {
        $pattern = $null
        if ($entry.Window.Element.TryGetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern, [ref]$pattern) -and $pattern.Current.WindowVisualState -eq [System.Windows.Automation.WindowVisualState]::Minimized) {
            $pattern.SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Normal)
        }
    }
    catch { }
    $already = [Venom.Hands]::Foreground() -eq $entry.Handle
    $focused = [Venom.Hands]::Focus($entry.Handle)
    $filled = Expand-Window $entry.Window
    $data = @{ window = $entry.Handle; title = $entry.Title; app = $entry.App; reused = $true; focused = $focused; filled = $filled }
    if ($already -and $focused) { return New-Result $true "'$($entry.Title)' was already in front, so this changed nothing. Use what it shows." $data }
    if (-not $focused) { return New-Result $false "Windows did not let me bring '$($entry.Title)' to the front." $data }
    return New-Result $true "Brought the open window '$($entry.Title)' to the front." $data
}

function Invoke-Observe($Request) {
    $handle = Get-Arg $Request 'window'
    $desktop = (Get-Arg $Request 'desktop') -eq $true
    $behind = [long[]]@(@(Get-Arg $Request 'behind') | Where-Object { $null -ne $_ } | ForEach-Object { [long]$_ })
    $own = [long[]]@(@(Get-Arg $Request 'own') | Where-Object { $null -ne $_ } | ForEach-Object { [long]$_ })
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    $waited = [Venom.Hands]::Calm(300, 3000, [long[]]@($own + $behind))
    $spent = [ordered]@{ calm = $watch.ElapsedMilliseconds }
    $tops = @(Get-TopWindows)
    $spent.windows = $watch.ElapsedMilliseconds
    if ($null -ne $handle -and @($tops | Where-Object { $_.Handle -eq [long]$handle }).Length -eq 0) { $handle = $null }
    $front = [Venom.Hands]::Foreground()
    $target = if ($desktop) { [long]0 } elseif ($null -ne $handle) { [long]$handle } elseif ($behind.Length -gt 0 -and $behind -contains $front) { [Venom.Hands]::Behind($behind) } else { $front }
    if ($target -eq 0) { $desktop = $true }
    $window = @(if (-not $desktop) { $tops | Where-Object { $_.Handle -eq $target } })
    if ($window.Length -eq 0 -and -not $desktop -and $target -ne 0) { $window = @(Get-WindowAt $target | Where-Object { $null -ne $_ }) }
    $screen = [Venom.Hands]::Screen()
    $scale = [Math]::Min(1.0, $PictureWidth / [double]$screen[0])
    $width = [Math]::Max(1, [int][Math]::Round($screen[0] * $scale))
    $height = [Math]::Max(1, [int][Math]::Round($screen[1] * $scale))
    $marks = @()
    $script:Greyed = @()
    $script:OwnWindows = $own
    $title = ''
    $app = ''
    if ($window.Length -gt 0 -and $ShellClasses -notcontains $window[0].Class) {
        $title = ([string]$window[0].Name -replace '\s+', ' ').Trim()
        if ($title.Length -gt 300) { $title = $title.Substring(0, 297) + '...' }
        $app = [string]$window[0].Process
        if ($app.Length -gt 120) { $app = $app.Substring(0, 120) }
        $pages = [Venom.Hands]::WakePages($window[0].Handle)
        $fresh = $pages -gt 0 -and -not $script:Woken.ContainsKey($target)
        if ($fresh) {
            $script:Woken[$target] = $true
            Start-Sleep -Milliseconds 1200
        }
        $marks = @(Get-Marks $window[0] $scale $width $height)
        $wanted = if ($fresh) { $MarkLimit } else { $FewMarks }
        for ($try = 0; $pages -gt 0 -and $marks.Length -lt $wanted -and $try -lt 4; $try++) {
            Start-Sleep -Milliseconds 700
            [void][Venom.Hands]::WakePages($window[0].Handle)
            $again = @(Get-Marks $window[0] $scale $width $height)
            if ($again.Length -le $marks.Length) { break }
            $marks = $again
        }
    }
    elseif ($null -ne $handle) { return New-Result $false 'The window VENOM was looking at is closed.' }
    $boxes = New-Object 'System.Collections.Generic.List[int]'
    foreach ($mark in $marks) { $boxes.AddRange([int[]]@($mark.X, $mark.Y, $mark.W, $mark.H)) }
    $spent.buttons = $watch.ElapsedMilliseconds
    $print = [Venom.Hands]::Print()
    $detailed = [Venom.Hands]::FinePrint()
    $redrawn = $null -ne $script:LastLook -and [Venom.Hands]::Redrawn($script:LastLook.Detailed, $detailed)
    $picture = [Venom.Hands]::Look($width, $height, $boxes.ToArray(), $PictureLimit)
    $spent.picture = $watch.ElapsedMilliseconds
    $list = New-Object System.Collections.ArrayList
    $focused = $null
    for ($index = 0; $index -lt $marks.Length; $index++) {
        $mark = $marks[$index]
        if ($mark.Focused -and $null -eq $focused) { $focused = $index + 1 }
        [void]$list.Add(@{
                id = $index + 1; kind = $mark.Kind; name = $mark.Name; editable = $mark.Editable; password = $mark.Password
                box = @{ x = $mark.X; y = $mark.Y; width = $mark.W; height = $mark.H }
            })
    }
    $calm = $waited -ge 0
    $opened = @(Get-OpenWindows $tops $own)
    $spent.tabs = $watch.ElapsedMilliseconds
    $script:LastOpen = $opened
    $observation = @{
        picture = $picture.Data; width = $picture.Width; height = $picture.Height
        window = $title; app = $app; marks = $list.ToArray(); focused = $focused; calm = $calm; greyed = [object[]]@($script:Greyed)
        open = [object[]]@($opened | ForEach-Object { @{ app = $_.App; title = $_.Title; tabs = [object[]]@($_.Tabs); profile = $_.Profile } })
    }
    $handles = [object[]]@($opened | ForEach-Object { [long]$_.Handle })
    $what = if ($title.Length -gt 0) { "'$title'" } else { 'the desktop' }
    $shell = $window.Length -eq 0 -or $ShellClasses -contains $window[0].Class
    $script:LastLook = @{ Window = $target; Scale = $scale; Marks = $marks; Print = $print; Detailed = $detailed; Shell = $shell }
    $blinked = [object[]]@([Venom.Eyes]::Blinked())
    $data = @{ observation = $observation; opened = $handles; blinked = $blinked; redrawn = $redrawn; window = $target; front = ($front -eq $target); scale = $scale; calm = $calm; waited = [Math]::Abs($waited); spent = $spent }
    $still = if ($calm) { '' } else { ' The screen was still moving when I looked.' }
    [Venom.Eyes]::Arm($target)
    return New-Result $true "Looked at the screen and $what, and found $($list.Count) things to use.$still" $data
}

$KeyCodes = @{
    'enter' = @(0x0D); 'tab' = @(0x09); 'escape' = @(0x1B); 'backspace' = @(0x08); 'delete' = @(0x2E)
    'up' = @(0x26); 'down' = @(0x28); 'left' = @(0x25); 'right' = @(0x27)
    'page_up' = @(0x21); 'page_down' = @(0x22); 'home' = @(0x24); 'end' = @(0x23)
    'ctrl+a' = @(0x11, 0x41); 'ctrl+c' = @(0x11, 0x43); 'ctrl+v' = @(0x11, 0x56); 'ctrl+f' = @(0x11, 0x46)
    'ctrl+l' = @(0x11, 0x4C); 'ctrl+t' = @(0x11, 0x54); 'ctrl+w' = @(0x11, 0x57); 'ctrl+home' = @(0x11, 0x24); 'ctrl+end' = @(0x11, 0x23)
    'alt+left' = @(0x12, 0x25); 'alt+tab' = @(0x12, 0x09); 'win' = @(0x5B); 'win+d' = @(0x5B, 0x44); 'f5' = @(0x74)
    'win+up' = @(0x5B, 0x26); 'win+down' = @(0x5B, 0x28); 'shift+tab' = @(0x10, 0x09); 'ctrl+tab' = @(0x11, 0x09); 'space' = @(0x20)
}
$HeldCodes = @{ 'ctrl' = 0x11; 'alt' = 0x12; 'shift' = 0x10 }
$NamedCodes = @{
    'enter' = 0x0D; 'tab' = 0x09; 'escape' = 0x1B; 'space' = 0x20; 'backspace' = 0x08; 'delete' = 0x2E; 'insert' = 0x2D
    'up' = 0x26; 'down' = 0x28; 'left' = 0x25; 'right' = 0x27; 'page_up' = 0x21; 'page_down' = 0x22; 'home' = 0x24; 'end' = 0x23
    'plus' = 0xBB; 'minus' = 0xBD; 'comma' = 0xBC; 'period' = 0xBE; 'slash' = 0xBF; 'backslash' = 0xDC; 'semicolon' = 0xBA; 'quote' = 0xDE
    'backquote' = 0xC0; 'bracket_left' = 0xDB; 'bracket_right' = 0xDD
}
$StrokeLimit = 40
$script:LastLook = $null
$SealedLimit = 256
$ChangeReach = 140
$ChangePixels = 3
$StirMs = 2000

function Get-LookWindow {
    if ($null -eq $script:LastLook) { throw 'VENOM has not looked at the screen yet, so it does not know where to act.' }
    if ($script:LastLook.Window -eq 0) { throw 'VENOM only looked at the desktop, so it opens an app before it clicks or types.' }
    $window = @(Get-TopWindows | Where-Object { $_.Handle -eq $script:LastLook.Window })
    if ($window.Length -eq 0) { $window = @(Get-WindowAt $script:LastLook.Window | Where-Object { $null -ne $_ }) }
    if ($window.Length -eq 0) { throw 'The window VENOM looked at is closed.' }
    if (-not [Venom.Hands]::Focus($window[0].Handle)) { throw "I could not bring '$($window[0].Name)' to the front, so I did nothing." }
    return $window[0]
}

function Get-MarkPoint($Mark) {
    $scale = [double]$script:LastLook.Scale
    return @([int][Math]::Round(($Mark.X + $Mark.W / 2.0) / $scale), [int][Math]::Round(($Mark.Y + $Mark.H / 2.0) / $scale))
}

function Get-LookMark($Number) {
    $marks = @($script:LastLook.Marks)
    $index = [int]$Number - 1
    if ($index -lt 0 -or $index -ge $marks.Length) { throw "There is no mark $Number on the last look, so I did nothing." }
    return $marks[$index]
}

$SpotKinds = @{
    'Button' = 'button'; 'SplitButton' = 'button'; 'Hyperlink' = 'link'; 'Edit' = 'box'; 'ComboBox' = 'list'; 'List' = 'list'
    'CheckBox' = 'check'; 'RadioButton' = 'check'; 'ListItem' = 'item'; 'TreeItem' = 'item'; 'DataItem' = 'item'; 'TabItem' = 'tab'; 'MenuItem' = 'menu'
}

function Invoke-Spot($Request) {
    if ($null -eq $script:LastLook) { return New-Result $false 'VENOM has not looked at the screen yet, so it cannot read a spot.' }
    $scale = [double]$script:LastLook.Scale
    $x = [double](Get-Arg $Request 'x') / $scale
    $y = [double](Get-Arg $Request 'y') / $scale
    try { $element = $Automation::FromPoint((New-Object System.Windows.Point -ArgumentList $x, $y)) }
    catch { return New-Result $false 'VENOM could not read what is at that spot.' @{ kind = 'other'; name = ''; password = $false } }
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $kind = 'other'
    $name = ''
    $password = $false
    for ($depth = 0; $null -ne $element -and $depth -lt 6; $depth++) {
        $current = $element.Current
        $type = $current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        $label = ([string]$current.Name -replace '\s+', ' ').Trim()
        if ($SpotKinds.ContainsKey($type)) {
            $kind = $SpotKinds[$type]
            $name = $label
            $password = [bool]$current.IsPassword
            break
        }
        if ($name.Length -eq 0) { $name = $label }
        $element = $walker.GetParent($element)
    }
    if ($name.Length -gt 120) { $name = $name.Substring(0, 117) + '...' }
    return New-Result $true "At that spot: $kind '$name'." @{ kind = $kind; name = $name; password = $password }
}

function Get-Target($Move) {
    $mark = Get-Arg $Move 'mark'
    if ($null -ne $mark) {
        $chosen = Get-LookMark $mark
        return @{ Point = (Get-MarkPoint $chosen); Mark = $chosen; Label = "mark $mark '$($chosen.Name)'" }
    }
    $point = Get-Arg $Move 'point'
    if ($null -ne $point) {
        $scale = [double]$script:LastLook.Scale
        $x = [int][Math]::Round([double](Get-Arg $point 'x') / $scale)
        $y = [int][Math]::Round([double](Get-Arg $point 'y') / $scale)
        return @{ Point = @($x, $y); Mark = $null; Label = "the point $(Get-Arg $point 'x'),$(Get-Arg $point 'y')" }
    }
    return $null
}

function Invoke-MoveClick($Window, $Move) {
    $target = Get-Target $Move
    if ($null -eq $target) { return New-Result $false 'I was not told where to click.' }
    $times = if ((Get-Arg $Move 'double') -eq $true) { 2 } else { 1 }
    $before = [Venom.Hands]::Print()
    if (-not [Venom.Hands]::ClickTimes($Window.Handle, $target.Point[0], $target.Point[1], $times)) {
        return New-Result $false "Something else is covering $($target.Label) in '$($Window.Name)', so I clicked nothing."
    }
    $stirred = [Venom.Hands]::Stir($before, $target.Point[0], $target.Point[1], $ChangeReach, $StirMs)
    $how = if ($times -eq 2) { 'Double-clicked' } else { 'Clicked' }
    $quiet = if ($stirred -lt 0) { " Nothing beyond it changed in the next $($StirMs / 1000) seconds, so the page may still be working on it." } else { '' }
    return New-Result $true "$how $($target.Label) in '$($Window.Name)'.$quiet" @{ window = $Window.Handle; stirred = $stirred }
}

function Get-TypeCheck($Before, $After, [string]$Text, [string]$How) {
    if ($null -eq $After) { return 'unreadable' }
    $wanted = (ConvertTo-Lines $Text).TrimEnd("`n")
    $arrived = ConvertTo-Lines ([string]$After)
    $fits = switch ($How) {
        'replace' { $arrived.Trim().StartsWith($wanted.Trim(), [StringComparison]::Ordinal) }
        'end' { $arrived.TrimEnd().EndsWith($wanted.TrimEnd(), [StringComparison]::Ordinal) }
        default { $arrived.Contains($wanted) }
    }
    if ($fits) { return 'match' }
    if ($null -ne $Before -and (ConvertTo-Lines ([string]$Before)) -ceq $arrived) { return 'unreadable' }
    return 'different'
}

function Get-Number([string]$Text) {
    if ($Text -notmatch '^\D{0,3}?([+-]?\d+(?:[.,]\d+)?)\D{0,12}$') { return $null }
    return [double]::Parse($Matches[1].Replace(',', '.'), [Globalization.CultureInfo]::InvariantCulture)
}

function Get-Focused {
    try { return $Automation::FocusedElement } catch { return $null }
}

function Test-NumberBox($Element) {
    if ($null -eq $Element) { return $false }
    try { $type = $Element.Current.ControlType.ProgrammaticName -replace '^ControlType\.', '' } catch { return $false }
    return ($type -eq 'Edit' -or $type -eq 'Spinner') -and $null -ne (Get-Number ([string](Read-Element $Element)).Trim())
}

function Read-Element($Element) {
    if ($null -eq $Element) { return $null }
    try { return [string]$Element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value } catch { }
    try { return [string]$Element.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(-1) } catch { }
    return $null
}

function Send-Number($Window, $Element, [string]$Way, [string]$Text) {
    if ($Way -eq 'set') {
        try {
            $Element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Text)
            return $true
        }
        catch { return $false }
    }
    if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]@(0x11, 0x41))) { return $false }
    Start-Sleep -Milliseconds 120
    if ($Way -eq 'paste') { return (Send-Paste $Window.Handle $Text) }
    return ([Venom.Hands]::Type($Window.Handle, $Text, 40) -eq $Text.Length)
}

function Set-NumberBox($Window, $Target, [string]$Text, [bool]$Enter) {
    $wanted = Get-Number $Text
    $shown = $null
    foreach ($way in @('type', 'paste', 'set')) {
        $clicks = if ($way -eq 'paste') { 2 } else { 1 }
        if (-not [Venom.Hands]::ClickTimes($Window.Handle, $Target.Point[0], $Target.Point[1], $clicks)) { break }
        Start-Sleep -Milliseconds 200
        $element = Get-Focused
        if (-not (Test-NumberBox $element)) { break }
        if (-not (Send-Number $Window $element $way $Text)) { continue }
        Start-Sleep -Milliseconds 200
        if ($Enter) {
            [void][Venom.Hands]::Chord($Window.Handle, [int[]]@(0x0D))
            Start-Sleep -Milliseconds 350
        }
        $after = Read-Element $element
        if ($null -eq $after) { return @{ Verified = 'unreadable'; Shown = $null; Way = $way } }
        $shown = $after.Trim()
        if ((Get-Number $shown) -eq $wanted) { return @{ Verified = 'match'; Shown = $shown; Way = $way } }
    }
    return @{ Verified = 'different'; Shown = $shown; Way = 'every' }
}

function Invoke-NumberBox($Window, $Target, [string]$Text, [bool]$Enter) {
    $set = Set-NumberBox $Window $Target $Text $Enter
    $data = @{ window = $Window.Handle; verified = $set.Verified; typed = $Text.Length; way = $set.Way }
    $pressed = if ($Enter) { ' and pressed Enter' } else { '' }
    if ($set.Verified -eq 'match') { return New-Result $true "Set $($Target.Label) to $Text$pressed, and checked that it now shows '$($set.Shown)'." $data }
    if ($set.Verified -eq 'unreadable') { return New-Result $true "Typed $Text into $($Target.Label)$pressed, but the box does not show its number back, so look whether it is right." $data }
    if ($null -ne $set.Shown) { $data['arrived'] = $set.Shown }
    return New-Result $false "$($Target.Label) still shows '$($set.Shown)' and not $Text. I typed it, pasted it and set it directly, so this box does not take the number this way." $data
}

function Get-FileWindow($Window, $Move, [string]$Text) {
    if ($Text.Trim().Length -eq 0 -or $Text.Length -gt $TypeLimit -or $Text -match '[\r\n]') { return [long]0 }
    $number = Get-Arg $Move 'mark'
    $astray = $null -ne $number -and (Get-LookMark $number).Editable -ne $true
    if (-not $astray -and $Text.Trim() -notmatch $WholePath) { return [long]0 }
    return [Venom.Hands]::FileWindow($Window.Handle)
}

function Set-FileBox($Window, [long]$Box, [string]$Text) {
    $ways = if ([Venom.Hands]::IsSaveBox($Box)) { @('paste', 'type') } else { @('set', 'paste') }
    foreach ($way in $ways) {
        if ($way -eq 'set') { [void][Venom.Hands]::SetBoxText($Box, $Text) }
        else {
            if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]@(0x11, 0x41))) { return $false }
            Start-Sleep -Milliseconds 120
            $sent = if ($way -eq 'paste') { Send-Paste $Window.Handle $Text } else { [Venom.Hands]::Type($Window.Handle, $Text, 10) -eq $Text.Length }
            if (-not $sent) { continue }
        }
        Start-Sleep -Milliseconds 150
        if ([Venom.Hands]::BoxText($Box) -ceq $Text) { return $true }
    }
    return $false
}

function Wait-Closed([long]$Handle, [int]$TimeoutMs) {
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while ([Venom.Hands]::Exists($Handle)) {
        if ($watch.ElapsedMilliseconds -ge $TimeoutMs) { return $false }
        Start-Sleep -Milliseconds 100
    }
    return $true
}

function Invoke-FileBox($Window, [long]$Box, [string]$Text, [bool]$Enter) {
    $wanted = $Text.Trim()
    if ($wanted -match $WholePath) { $wanted = $wanted.Trim('"') }
    $middle = [Venom.Hands]::Middle($Box)
    if ($middle.Length -ne 2 -or -not [Venom.Hands]::ClickTimes($Window.Handle, $middle[0], $middle[1], 1)) {
        return New-Result $false "Something else is covering the file name box in '$($Window.Name)', so I typed nothing. Close the message in front first."
    }
    Start-Sleep -Milliseconds 150
    if (-not (Set-FileBox $Window $Box $wanted)) {
        $arrived = [Venom.Hands]::BoxText($Box)
        if ($arrived.Length -gt 300) { $arrived = $arrived.Substring(0, 300) }
        return New-Result $false "The file name box in '$($Window.Name)' did not take the text, so I did not press Enter." @{ window = $Window.Handle; verified = 'different'; typed = $wanted.Length; arrived = $arrived }
    }
    $after = ''
    if ($Enter) {
        if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]@(0x0D))) { return New-Result $false "'$($Window.Name)' lost focus before I could press Enter." @{ window = $Window.Handle; verified = 'match'; typed = $wanted.Length } }
        $after = if (Wait-Closed $Window.Handle 4000) { ', then pressed Enter, and the file window closed' } else { ', then pressed Enter, but the file window is still open, so look for a message in front of it' }
    }
    return New-Result $true "Typed $($wanted.Length) characters into the file name box and checked that it arrived$after." @{ window = $Window.Handle; verified = 'match'; typed = $wanted.Length; file_box = $true }
}

function Invoke-MoveType($Window, $Move) {
    $asked = [string](Get-Arg $Move 'text')
    $files = Get-FileWindow $Window $Move $asked
    if ($files -ne 0) {
        [void][Venom.Hands]::Focus($files)
        $result = Invoke-FileBox ([pscustomobject]@{ Handle = $files; Name = 'the file window' }) ([Venom.Hands]::FileNameBox($files)) $asked ((Get-Arg $Move 'enter') -eq $true)
        $result.Data['window'] = $Window.Handle
        return $result
    }
    $text = [string](Get-Arg $Move 'text')
    if ($text.Length -eq 0 -or $text.Length -gt $TypeLimit) { return New-Result $false "I can type 1 to $TypeLimit characters in one move." }
    $target = Get-Target $Move
    if ($null -ne $target) {
        if ($null -ne $target.Mark -and $target.Mark.Password) { return New-Result $false 'That is a password box, and VENOM never types passwords. Please type it yourself.' }
        if (-not [Venom.Hands]::ClickTimes($Window.Handle, $target.Point[0], $target.Point[1], 1)) {
            return New-Result $false "Something else is covering $($target.Label), so I typed nothing."
        }
        Start-Sleep -Milliseconds 200
    }
    $how = 'here'
    if ($null -ne $target -and $null -ne $target.Mark -and $target.Mark.Editable -eq $true) {
        $how = if ($target.Mark.Line -eq $true -and -not (ConvertTo-Lines ([string](Read-FocusedText))).Contains("`n")) { 'replace' } else { 'end' }
    }
    if ($how -ne 'end' -and $null -ne $target -and $null -ne $target.Mark -and $null -ne (Get-Number $text.Trim()) -and (Test-NumberBox (Get-Focused))) {
        return (Invoke-NumberBox $Window $target $text.Trim() ((Get-Arg $Move 'enter') -eq $true))
    }
    $place = if ($how -eq 'replace') { [int[]]@(0x11, 0x41) } elseif ($how -eq 'end') { [int[]]@(0x11, 0x23) } else { $null }
    if ($null -ne $place) {
        if (-not [Venom.Hands]::Chord($Window.Handle, $place)) { return New-Result $false "'$($Window.Name)' was not in front, so I typed nothing." }
        Start-Sleep -Milliseconds 120
    }
    $before = Read-FocusedText
    $sent = Send-Text $Window.Handle $text
    $done = $sent.Done
    if ($sent.Password) { return New-Result $false "The place to type is a password box, and VENOM never types passwords. Typed $done of $($text.Length) characters." @{ typed = $done } }
    if ($done -lt $text.Length) { return New-Result $false "'$($Window.Name)' lost focus, so I stopped after $done of $($text.Length) characters." @{ typed = $done } }
    Start-Sleep -Milliseconds 250
    if ($how -eq 'replace') {
        [void][Venom.Hands]::Chord($Window.Handle, [int[]]@(0x2E))
        Start-Sleep -Milliseconds 120
    }
    $after = Read-FocusedText
    $verified = Get-TypeCheck $before $after $text $how
    $enterWanted = (Get-Arg $Move 'enter') -eq $true
    if ($enterWanted -and $verified -ne 'different') { [void][Venom.Hands]::Chord($Window.Handle, [int[]]@(0x0D)) }
    $where = switch ($how) {
        'replace' { " into $($target.Label) in place of what was there" }
        'end' { " at the end of $($target.Label)" }
        default { if ($null -ne $target) { " into $($target.Label)" } else { '' } }
    }
    $check = switch ($verified) { 'match' { ' and checked that it arrived' } 'different' { ', but what arrived looks different' } 'unreadable' { ', but this place does not show its text back, so I could not check it' } default { '' } }
    $enter = if (-not $enterWanted) { '' } elseif ($verified -eq 'different') { ', so I did not press Enter' } else { ', then pressed Enter' }
    $data = @{ window = $Window.Handle; verified = $verified; typed = $done }
    if ($verified -eq 'different') {
        $arrived = ConvertTo-Lines ([string]$after)
        $data['arrived'] = if ($arrived.Length -gt 300) { $arrived.Substring($arrived.Length - 300) } else { $arrived }
    }
    return New-Result ($verified -ne 'different') "Typed $($text.Length) characters$where$check$enter." $data
}

function Invoke-MoveSecret($Window, $Move) {
    $text = [string](Get-Arg $Move 'text')
    $length = $text.Length
    if ($length -eq 0 -or $length -gt $SealedLimit) { return New-Result $false 'The sealed secret was empty or too long, so I typed nothing.' }
    $target = Get-Target $Move
    if ($null -eq $target -or $null -eq $target.Mark -or $target.Mark.Editable -ne $true) { return New-Result $false 'That is not a box to type into, so I typed nothing.' }
    if (-not [Venom.Hands]::ClickTimes($Window.Handle, $target.Point[0], $target.Point[1], 1)) { return New-Result $false "Something else is covering $($target.Label), so I typed nothing." }
    Start-Sleep -Milliseconds 200
    if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]@(0x11, 0x41))) { return New-Result $false "'$($Window.Name)' was not in front, so I typed nothing." }
    Start-Sleep -Milliseconds 80
    $done = 0
    while ($done -lt $length) {
        $chunk = $text.Substring($done, [Math]::Min(32, $length - $done))
        $typed = [Venom.Hands]::Type($Window.Handle, $chunk, 10)
        $done += $typed
        if ($typed -lt $chunk.Length) { break }
    }
    $text = $null
    $chunk = $null
    if ($done -lt $length) { return New-Result $false "'$($Window.Name)' lost focus, so the secret was not filled in fully." }
    return New-Result $true "Filled the sealed secret into $($target.Label)." @{ window = $Window.Handle }
}

function Invoke-MoveKey($Window, $Move) {
    $name = ([string](Get-Arg $Move 'key')).ToLowerInvariant()
    if (-not $KeyCodes.ContainsKey($name)) { return New-Result $false "The key '$name' is not on VENOM's list." }
    if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]$KeyCodes[$name])) { return New-Result $false "'$($Window.Name)' was not in front, so I pressed nothing." }
    return New-Result $true "Pressed $name in '$($Window.Name)'." @{ window = $Window.Handle }
}

function Get-ShortcutCodes([string]$Keys) {
    $codes = @()
    $parts = @($Keys.ToLowerInvariant().Split('+'))
    for ($index = 0; $index -lt $parts.Length; $index++) {
        $part = $parts[$index]
        if ($index -lt $parts.Length - 1) {
            if (-not $HeldCodes.ContainsKey($part)) { return $null }
            $codes += $HeldCodes[$part]
        }
        elseif ($NamedCodes.ContainsKey($part)) { $codes += $NamedCodes[$part] }
        elseif ($part -cmatch '^[a-z0-9]$') { $codes += [int][char]($part.ToUpperInvariant()) }
        elseif ($part -cmatch '^f([1-9]|1[0-2])$') { $codes += 0x6F + [int]$part.Substring(1) }
        else { return $null }
    }
    if ($codes -contains 0x11 -and $codes -contains 0x12 -and $codes -contains 0x2E) { return $null }
    return $codes
}

function Invoke-MoveShortcut($Window, $Move) {
    $name = [string](Get-Arg $Move 'keys')
    $codes = @(Get-ShortcutCodes $name | Where-Object { $null -ne $_ })
    if ($codes.Length -eq 0) { return New-Result $false "The shortcut '$name' is not one VENOM can press." }
    $times = [Math]::Min(20, [Math]::Max(1, [int](Get-Arg $Move 'times')))
    if (Test-PasswordFocus) { return New-Result $false 'The keyboard is in a password box, so I pressed nothing.' }
    for ($round = 0; $round -lt $times; $round++) {
        if (-not [Venom.Hands]::Chord($Window.Handle, [int[]]$codes)) { return New-Result $false "'$($Window.Name)' was not in front, so I pressed $name $round of $times times." }
    }
    $often = if ($times -gt 1) { " $times times" } else { '' }
    return New-Result $true "Pressed $name$often in '$($Window.Name)'." @{ window = $Window.Handle }
}

function Invoke-MoveDraw($Window, $Move) {
    $path = @(Get-Arg $Move 'path')
    if ($path.Length -lt 1 -or $path.Length -gt $StrokeLimit) { return New-Result $false "I can draw through 1 to $StrokeLimit points in one move." }
    $scale = [double]$script:LastLook.Scale
    $size = [Venom.Hands]::Screen()
    $xs = [int[]]@($path | ForEach-Object { [Math]::Min($size[0] - 1, [Math]::Max(0, [int][Math]::Round([double](Get-Arg $_ 'x') / $scale))) })
    $ys = [int[]]@($path | ForEach-Object { [Math]::Min($size[1] - 1, [Math]::Max(0, [int][Math]::Round([double](Get-Arg $_ 'y') / $scale))) })
    $button = [string](Get-Arg $Move 'button')
    $number = switch ($button) { 'right' { 1 } 'middle' { 2 } default { 0 } }
    $held = [int[]]@(@(Get-Arg $Move 'hold') | Where-Object { $null -ne $_ -and $HeldCodes.ContainsKey([string]$_) } | ForEach-Object { $HeldCodes[[string]$_] })
    $first = "$(Get-Arg $path[0] 'x'),$(Get-Arg $path[0] 'y')"
    $last = "$(Get-Arg $path[$path.Length - 1] 'x'),$(Get-Arg $path[$path.Length - 1] 'y')"
    $before = [Venom.Hands]::Print()
    if (-not [Venom.Hands]::Stroke($Window.Handle, $xs, $ys, $number, $held)) { return New-Result $false "Something else is covering $first in '$($Window.Name)', or she took the mouse, so I stopped." }
    $stirred = [Venom.Hands]::Stir($before, $xs[$xs.Length - 1], $ys[$ys.Length - 1], $ChangeReach, 600)
    $with = if ($held.Length -gt 0) { " holding $(@(Get-Arg $Move 'hold') -join '+')" } else { '' }
    $how = if ($path.Length -eq 1) { "Pressed the $button button at $first" } else { "Drew with the $button button from $first to $last through $($path.Length) points" }
    return New-Result $true "$how$with in '$($Window.Name)'." @{ window = $Window.Handle; stirred = $stirred }
}

function Invoke-MoveScroll($Window, $Move) {
    $steps = [int](Get-Arg $Move 'steps')
    if ($steps -lt 1 -or $steps -gt 10) { return New-Result $false 'I can scroll 1 to 10 steps in one move.' }
    $direction = [string](Get-Arg $Move 'direction')
    if (@('up', 'down') -notcontains $direction) { return New-Result $false 'I can only scroll up or down.' }
    $target = Get-Target $Move
    $point = if ($null -ne $target) { $target.Point } else { [Venom.Hands]::Center($Window.Handle) }
    $notches = if ($direction -eq 'down') { -$steps } else { $steps }
    if (-not [Venom.Hands]::Wheel($Window.Handle, $point[0], $point[1], $notches)) { return New-Result $false "Something else is covering '$($Window.Name)', so I did not scroll." }
    return New-Result $true "Scrolled $direction $steps steps in '$($Window.Name)'." @{ window = $Window.Handle }
}

$AgainReach = 24
$AgainMs = 45000
$HeldClock = [System.Diagnostics.Stopwatch]::StartNew()
$script:HeldBack = $null

function Test-OwnElement($Element) {
    try { $owner = $Element.Current.ProcessId } catch { return $false }
    foreach ($handle in $script:OwnWindows) {
        try { if ($Automation::FromHandle([IntPtr][long]$handle).Current.ProcessId -eq $owner) { return $true } } catch { }
    }
    return $false
}

function Test-NamedAt($Target) {
    $window = @(Get-TopWindows | Where-Object { $_.Handle -eq $script:LastLook.Window })
    if ($window.Length -eq 0) { return $false }
    $active = (New-MarkCache).Activate()
    try { $found = $window[0].Element.FindAll($TreeScope::Descendants, $MarkCondition) }
    finally { $active.Dispose() }
    foreach ($element in $found) {
        try {
            $rect = $element.Cached.BoundingRectangle
            $inside = $Target.Point[0] -ge $rect.Left -and $Target.Point[0] -le $rect.Right -and $Target.Point[1] -ge $rect.Top -and $Target.Point[1] -le $rect.Bottom
            $name = ([string]$element.Cached.Name -replace '\s+', ' ').Trim()
            if ($name.Length -gt 120) { $name = $name.Substring(0, 117) + '...' }
            if ($inside -and $element.Cached.IsEnabled -and $name -ceq $Target.Mark.Name) { return $true }
        }
        catch { }
    }
    return $false
}

function Test-StillThere($Target) {
    if ($null -eq $Target.Mark -or $Target.Mark.Name.Length -eq 0) { return $false }
    try {
        $element = $Automation::FromPoint((New-Object System.Windows.Point -ArgumentList ([double]$Target.Point[0]), ([double]$Target.Point[1])))
        if ($null -ne $element -and (Test-OwnElement $element)) { return (Test-NamedAt $Target) }
        $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
        for ($depth = 0; $null -ne $element -and $depth -lt 6; $depth++) {
            $name = ([string]$element.Current.Name -replace '\s+', ' ').Trim()
            if ($name.Length -gt 120) { $name = $name.Substring(0, 117) + '...' }
            if ($name -ceq $Target.Mark.Name) { return $true }
            $element = $walker.GetParent($element)
        }
    }
    catch { }
    return $false
}

function Test-ChosenAgain($Target) {
    $held = $script:HeldBack
    $name = if ($null -ne $Target.Mark) { $Target.Mark.Name } else { '' }
    $script:HeldBack = @{ X = $Target.Point[0]; Y = $Target.Point[1]; Name = $name; Window = $script:LastLook.Window; At = $HeldClock.ElapsedMilliseconds }
    if ($null -eq $held -or $held.Window -ne $script:LastLook.Window -or $held.Name -cne $name -or $HeldClock.ElapsedMilliseconds - $held.At -gt $AgainMs) { return $false }
    if ([Math]::Abs($held.X - $Target.Point[0]) -gt $AgainReach -or [Math]::Abs($held.Y - $Target.Point[1]) -gt $AgainReach) { return $false }
    $script:HeldBack = $null
    return $true
}

function Test-Changed($Move) {
    if ($null -eq $script:LastLook -or @('click', 'type', 'scroll') -notcontains [string](Get-Arg $Move 'kind')) { return $false }
    $target = Get-Target $Move
    if ($null -eq $target) { return $false }
    if ([Venom.Hands]::Moved($script:LastLook.Print, [Venom.Hands]::Print(), $target.Point[0], $target.Point[1], $ChangeReach) -le $ChangePixels) { return $false }
    if (Test-StillThere $target) { return $false }
    return -not (Test-ChosenAgain $target)
}

function Invoke-DesktopMove($Move) {
    switch ([string](Get-Arg $Move 'kind')) {
        'click' {
            if ($null -ne (Get-Arg $Move 'mark')) { return New-Result $false 'There are no marks on the desktop; point at the picture instead.' }
            $target = Get-Target $Move
            if ($null -eq $target) { return New-Result $false 'I was not told where to click.' }
            $times = if ((Get-Arg $Move 'double') -eq $true) { 2 } else { 1 }
            if (-not [Venom.Hands]::Press($target.Point[0], $target.Point[1], $false, $times)) { return New-Result $false "I could not click $($target.Label)." }
            $how = if ($times -eq 2) { 'Double-clicked' } else { 'Clicked' }
            return New-Result $true "$how $($target.Label) on the desktop."
        }
        'key' {
            $name = ([string](Get-Arg $Move 'key')).ToLowerInvariant()
            if (-not $KeyCodes.ContainsKey($name)) { return New-Result $false "The key '$name' is not on VENOM's list." }
            if (-not [Venom.Hands]::Chord([Venom.Hands]::Foreground(), [int[]]$KeyCodes[$name])) { return New-Result $false 'The screen changed before I could press the key, so I pressed nothing.' }
            return New-Result $true "Pressed $name."
        }
        'type' {
            if ($null -ne (Get-Arg $Move 'mark')) { return New-Result $false 'There are no marks on the desktop to type into.' }
            if (Test-PasswordFocus) { return New-Result $false 'The place to type is a password box, and VENOM never types passwords.' }
            $text = [string](Get-Arg $Move 'text')
            if ($text.Length -eq 0 -or $text.Length -gt $TypeLimit) { return New-Result $false "I can type 1 to $TypeLimit characters in one move." }
            $typed = [Venom.Hands]::Type([Venom.Hands]::Foreground(), $text, 10)
            if ($typed -lt $text.Length) { return New-Result $false "The place to type lost focus, so I stopped after $typed of $($text.Length) characters." }
            if ((Get-Arg $Move 'enter') -eq $true) { [void][Venom.Hands]::Chord([Venom.Hands]::Foreground(), [int[]]@(0x0D)) }
            return New-Result $true "Typed $($text.Length) characters."
        }
        default { return New-Result $false 'On the desktop I can click, press a key or type; open the app first for anything else.' }
    }
}

function Invoke-Move($Request) {
    $move = Get-Arg $Request 'move'
    if ($null -eq $move) { return New-Result $false 'I was not told which move to make.' }
    if ($null -eq $script:LastLook) { return New-Result $false 'VENOM has not looked at the screen yet, so it does not know where to act.' }
    $sealed = [string](Get-Arg $move 'kind') -eq 'secret'
    if (-not $sealed -and (Test-Changed $move)) { return New-Result $false 'The screen changed right where I was about to act, so I did nothing. Look again and choose from what is there now.' @{ changed = $true } }
    if ($script:LastLook.Shell) { return Invoke-DesktopMove $move }
    $window = Get-LookWindow
    Start-Sleep -Milliseconds 120
    switch ([string](Get-Arg $move 'kind')) {
        'click' { return Invoke-MoveClick $window $move }
        'type' { return Invoke-MoveType $window $move }
        'key' { return Invoke-MoveKey $window $move }
        'scroll' { return Invoke-MoveScroll $window $move }
        'shortcut' { return Invoke-MoveShortcut $window $move }
        'draw' { return Invoke-MoveDraw $window $move }
        'secret' { return Invoke-MoveSecret $window $move }
        default { return New-Result $false 'That move is not on the menu.' }
    }
}

function Get-RemotePoint($Action) {
    $spot = Get-Arg $Action 'spot'
    if ($null -eq $spot) { return [Venom.Hands]::Here() }
    $size = [Venom.Hands]::Screen()
    $x = [int][Math]::Round([Math]::Min(1.0, [Math]::Max(0.0,[double](Get-Arg $spot 'x'))) * ($size[0] - 1))
    $y = [int][Math]::Round([Math]::Min(1.0, [Math]::Max(0.0,[double](Get-Arg $spot 'y'))) * ($size[1] - 1))
    return @($x, $y)
}

function Invoke-RemoteTouch([string]$Kind, $Action) {
    $point = Get-RemotePoint $Action
    if ($null -eq $point) { return New-Result $false 'I could not find the pointer.' }
    $x = $point[0]
    $y = $point[1]
    $at = @{ x = $x; y = $y }
    switch ($Kind) {
        'click' { return New-Result ([Venom.Hands]::Press($x, $y, $false, 1)) "Clicked at $x,$y." $at }
        'double' { return New-Result ([Venom.Hands]::Press($x, $y, $false, 2)) "Double-clicked at $x,$y." $at }
        'right' { return New-Result ([Venom.Hands]::Press($x, $y, $true, 1)) "Right-clicked at $x,$y." $at }
        'scroll' {
            $steps = [int](Get-Arg $Action 'steps')
            if ($steps -lt 1 -or $steps -gt 10) { return New-Result $false 'I can scroll 1 to 10 steps at a time.' }
            $notches = if ([string](Get-Arg $Action 'direction') -eq 'down') { -$steps } else { $steps }
            return New-Result ([Venom.Hands]::Roll($x, $y, $notches)) "Scrolled $steps steps at $x,$y." $at
        }
        default { return New-Result $false 'That touch is not on the menu.' }
    }
}

function Get-AutomationCaret {
    try {
        $element = $Automation::FocusedElement
        if ($null -eq $element) { return $null }
        $ranges = $element.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).GetSelection()
        if ($ranges.Length -eq 0) { return $null }
        $range = $ranges[0].Clone()
        $boxes = $range.GetBoundingRectangles()
        if ($boxes.Length -gt 0) { return @([int]$boxes[0].Left, [int]$boxes[0].Bottom) }
        [void]$range.MoveEndpointByUnit([System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start, [System.Windows.Automation.Text.TextUnit]::Character, -1)
        $boxes = $range.GetBoundingRectangles()
        if ($boxes.Length -eq 0) { return $null }
        $last = $boxes[$boxes.Length - 1]
        return @([int]$last.Right, [int]$last.Bottom)
    }
    catch { return $null }
}

function Get-RemoteCaret {
    $point = Get-AutomationCaret
    if ($null -eq $point) { $point = [Venom.Hands]::Caret() }
    if ($null -eq $point) { return $null }
    $size = [Venom.Hands]::Screen()
    $x = [double]$point[0] / [Math]::Max(1.0, [double]$size[0])
    $y = [double]$point[1] / [Math]::Max(1.0, [double]$size[1])
    if ($x -lt 0.0 -or $x -gt 1.0 -or $y -lt 0.0 -or $y -gt 1.0) { return $null }
    return @{ x = [Math]::Round($x, 4); y = [Math]::Round($y, 4) }
}

function Invoke-RemoteMove($Action) {
    $dx = [Math]::Min(1.0, [Math]::Max(-1.0,[double](Get-Arg $Action 'dx')))
    $dy = [Math]::Min(1.0, [Math]::Max(-1.0,[double](Get-Arg $Action 'dy')))
    $point = [Venom.Hands]::Nudge($dx, $dy)
    if ($null -eq $point) { return New-Result $false 'I could not move the pointer.' }
    return New-Result $true "Pointer at $($point[0]),$($point[1])." @{ x = $point[0]; y = $point[1] }
}

function Invoke-Remote($Request) {
    $action = Get-Arg $Request 'action'
    if ($null -eq $action) { return New-Result $false 'I was not told what to do.' }
    $kind = [string](Get-Arg $action 'kind')
    if ($kind -eq 'move') { return Invoke-RemoteMove $action }
    if ($kind -eq 'type' -or $kind -eq 'key') {
        $front = [Venom.Hands]::Foreground()
        if ($front -eq 0) { return New-Result $false 'No window is in front to type in.' }
        if ($kind -eq 'key') {
            $name = ([string](Get-Arg $action 'key')).ToLowerInvariant()
            if (-not $KeyCodes.ContainsKey($name)) { return New-Result $false "The key '$name' is not on VENOM's list." }
            $pressed = [Venom.Hands]::Chord($front, [int[]]$KeyCodes[$name])
            return New-Result $pressed "Pressed $name." @{ caret = (Get-RemoteCaret) }
        }
        $text = [string](Get-Arg $action 'text')
        $typed = [Venom.Hands]::Type($front, $text, 10)
        return New-Result ($typed -eq $text.Length) "Typed $typed of $($text.Length) characters." @{ caret = (Get-RemoteCaret) }
    }
    return Invoke-RemoteTouch $kind $action
}

function Invoke-Describe($Request) {
    $window = Resolve-Window $Request
    return New-Result $true $window.Name @{ title = $window.Name; window = $window.Handle; front = ([Venom.Hands]::Foreground() -eq $window.Handle) }
}

function Invoke-Eyes($Request) {
    return New-Result $true 'Watching.' @{ awake = [Venom.Eyes]::Awake(); moves = [Venom.Eyes]::Moves(); still = [Venom.Eyes]::Still() }
}

function Open-Eyes([string]$Op, $Request) {
    if (@('observe', 'move', 'open_app', 'eyes') -notcontains $Op) { return }
    $own = Get-Arg $Request 'own'
    if ($null -eq $own) { [Venom.Eyes]::Touch($null) }
    else { [Venom.Eyes]::Touch([long[]]@(@($own) | Where-Object { $null -ne $_ } | ForEach-Object { [long]$_ })) }
    if ($Op -eq 'move' -or $Op -eq 'open_app') { [Venom.Eyes]::Acting() }
}

function Invoke-Request([string]$Id, $Request) {
    $op = [string](Get-Arg $Request 'op')
    Open-Eyes $op $Request
    switch ($op) {
        'eyes' { return Invoke-Eyes $Request }
        'ping' { return New-Result $true 'ready' }
        'open_app' { return Invoke-OpenApp $Request }
        'type_text' { return Invoke-TypeText $Request }
        'click' { return Invoke-Click $Request }
        'screenshot' { return Invoke-Screenshot $Request }
        'run_script' { return Invoke-RunScript $Id $Request }
        'describe' { return Invoke-Describe $Request }
        'spot' { return Invoke-Spot $Request }
        'front' { return New-Result $true 'The window in front.' @{ window = [Venom.Hands]::Foreground() } }
        'observe' { return Invoke-Observe $Request }
        'move' { return Invoke-Move $Request }
        'remote' { return Invoke-Remote $Request }
        default { return New-Result $false 'The hands were asked for something that is not on the menu.' }
    }
}

try {
    [Venom.Hands]::Init()
    $screen = $true
    try { [void]$Automation::RootElement.Current.Name } catch { $screen = $false }
    $special = @(@($Apps.Keys | Where-Object { $_ -ne 'chrome' -or $null -ne $ChromePath } | ForEach-Object { $Apps[$_].Title }) + @($Browsers | ForEach-Object { $_.Name }))
    $appNames = @(@($special) + @(Get-StartApps $true | ForEach-Object { $_.Name }) | Sort-Object -Unique)
    $scripts = @('powershell')
    if ($null -ne $Python) { $scripts += 'python' }
    Send-Line @{ type = 'hello'; version = 12; apps = $appNames; scripts = $scripts; sandbox = [Venom.Hands]::SandboxReady(); screen = $screen; work = $WorkRoot }
}
catch {
    Send-Line @{ type = 'fatal'; detail = "The hands could not start: $($_.Exception.Message)" }
    exit 1
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ($line.Trim().Length -eq 0) { continue }
    $id = $null
    try {
        $request = ConvertFrom-Json -InputObject $line
        $id = [string](Get-Arg $request 'id')
        $result = Invoke-Request $id $request
    }
    catch {
        $result = New-Result $false ([string]$_.Exception.Message)
    }
    Send-Line @{ type = 'result'; id = $id; ok = [bool]$result.Ok; detail = [string]$result.Detail; data = $result.Data }
}
