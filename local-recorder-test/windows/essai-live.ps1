# Temporary Windows test UI. This is not the final recorder application.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Essai-Enregistreur'
$worker = Join-Path $PSScriptRoot 'dist\local-recorder\short-trial-cli.js'
$script:process = $null
$script:job = $null
$script:output = $null
$script:stopRequested = $false

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Essai enregistreur - prototype'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object System.Drawing.Size(580, 470)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)

function LabelAt($text, $x, $y, $width, $height) {
  $item = New-Object System.Windows.Forms.Label
  $item.Text = $text; $item.Location = New-Object System.Drawing.Point($x, $y); $item.Size = New-Object System.Drawing.Size($width, $height)
  $form.Controls.Add($item); return $item
}
$title = LabelAt 'Essai court : un seul live public' 20 16 530 30
$title.Font = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
$intro = LabelAt "Prototype : capture dʼenviron 30 secondes. Le résultat peut échouer ou être incomplet. Aucun envoi vers YouTube." 20 53 535 52
$handleLabel = LabelAt 'Pseudo TikTok :' 20 116 150 26
$handle = New-Object System.Windows.Forms.TextBox
$handle.Location = New-Object System.Drawing.Point(170, 114); $handle.Size = New-Object System.Drawing.Size(210, 27); $handle.MaxLength = 25
$form.Controls.Add($handle)
$qualityLabel = LabelAt 'Qualité :' 20 155 150 26
$quality = New-Object System.Windows.Forms.ComboBox
$quality.Location = New-Object System.Drawing.Point(170, 153); $quality.Size = New-Object System.Drawing.Size(120, 27)
$quality.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
[void]$quality.Items.Add('360p'); [void]$quality.Items.Add('480p'); $quality.SelectedIndex = 0
$form.Controls.Add($quality)
$consent = New-Object System.Windows.Forms.CheckBox
$consent.Text = "Jʼai lʼautorisation du créateur et mon accès respecte les conditions applicables de TikTok."
$consent.Location = New-Object System.Drawing.Point(20, 195); $consent.Size = New-Object System.Drawing.Size(540, 50)
$form.Controls.Add($consent)
$start = New-Object System.Windows.Forms.Button
$start.Text = 'Démarrer lʼessai'; $start.Location = New-Object System.Drawing.Point(20, 253); $start.Size = New-Object System.Drawing.Size(155, 36)
$form.Controls.Add($start)
$stop = New-Object System.Windows.Forms.Button
$stop.Text = 'Arrêter'; $stop.Location = New-Object System.Drawing.Point(190, 253); $stop.Size = New-Object System.Drawing.Size(100, 36); $stop.Enabled = $false
$form.Controls.Add($stop)
$openFolder = New-Object System.Windows.Forms.Button
$openFolder.Text = 'Ouvrir le dossier'; $openFolder.Location = New-Object System.Drawing.Point(305, 253); $openFolder.Size = New-Object System.Drawing.Size(165, 36); $openFolder.Enabled = $false
$form.Controls.Add($openFolder)
$status = LabelAt 'En attente. Le live doit déjà être en cours.' 20 307 535 128

function Running {
  if ($null -eq $script:process) { return $false }
  try { return -not $script:process.HasExited } catch { return $false }
}
function RequestStop {
  if ((Running) -and $null -ne $script:job) {
    try {
      [System.IO.File]::WriteAllText((Join-Path $script:job 'stop'), 'stop')
      $script:stopRequested = $true
      $status.Text = 'Arrêt demandé. Patientez pendant la finalisation.'
      $stop.Enabled = $false
    } catch { $status.Text = 'Impossible de demander lʼarrêt. Ne fermez pas cette fenêtre.' }
  }
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$timer.Add_Tick({
  if ($null -eq $script:job) { return }
  $file = Join-Path $script:job 'etat.json'
  $state = $null
  if (Test-Path -LiteralPath $file) {
    try {
      $share = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete
      $stream = [System.IO.File]::Open($file, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, $share)
      try { $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8); $state = $reader.ReadToEnd() | ConvertFrom-Json } finally { $stream.Dispose() }
      if (-not $script:stopRequested -or $state.state -in @('finalisation','termine','incomplet','annule','erreur')) {
        $text = [string]$state.message
        if ($null -ne $state.actualQuality) { $text += "`r`nRésolution mesurée : $($state.actualQuality.width) × $($state.actualQuality.height)." }
        if ($state.audioSampleVerified -eq $true) { $text += "`r`nUn échantillon audio a été détecté. Écoutez la vidéo pour vérifier le son." }
        if ($state.output) { $script:output = [string]$state.output; $text += "`r`nVidéo : $($state.output)" }
        $status.Text = $text
      }
    } catch { }
  }
  if (-not (Running)) {
    $timer.Stop(); $stop.Enabled = $false; $start.Enabled = $true; $handle.Enabled = $true; $quality.Enabled = $true; $consent.Enabled = $true
    $openFolder.Enabled = Test-Path -LiteralPath (Join-Path $script:job 'donnees')
    if ($null -eq $state -or $state.state -notin @('termine','incomplet','annule','erreur')) {
      $status.Text = 'Le programme sʼest arrêté sans confirmation. Les fichiers sont conservés ; un verrou peut nécessiter une vérification.'
    }
  }
})
$start.Add_Click({
  if (Running) { return }
  $name = $handle.Text.Trim()
  if ($name -notmatch '^@?[a-zA-Z0-9._]{1,24}$' -or $name -match '^@?\.{1,2}$') {
    [System.Windows.Forms.MessageBox]::Show('Saisissez uniquement le pseudo TikTok, sans lien.', 'Pseudo invalide') | Out-Null; return
  }
  if (-not $consent.Checked) { [System.Windows.Forms.MessageBox]::Show('La confirmation est nécessaire avant lʼessai.', 'Confirmation') | Out-Null; return }
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($null -eq $node -or -not (Test-Path -LiteralPath $worker)) {
    [System.Windows.Forms.MessageBox]::Show('Node.js ou un fichier du programme est introuvable. Vérifiez que le dossier ZIP a été entièrement extrait.', 'Essai impossible') | Out-Null; return
  }
  try {
    $id = [guid]::NewGuid().ToString(); $script:job = Join-Path (Join-Path $root 'essais') $id
    [System.IO.Directory]::CreateDirectory($script:job) | Out-Null
    $request = @{ handle = $name; quality = [string]$quality.SelectedItem; accepted = $true } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText((Join-Path $script:job 'demande.json'), $request, (New-Object System.Text.UTF8Encoding($false)))
    $script:output = $null; $script:stopRequested = $false
    $script:process = Start-Process -FilePath $node.Source -ArgumentList @(('"' + $worker + '"'), '--job', $id) -WindowStyle Hidden -PassThru
    $status.Text = 'Démarrage et vérification des prérequis…'; $start.Enabled = $false; $stop.Enabled = $true; $openFolder.Enabled = $false
    $handle.Enabled = $false; $quality.Enabled = $false; $consent.Enabled = $false; $timer.Start()
  } catch { $status.Text = 'Impossible de lancer lʼessai. Vérifiez les fichiers extraits et les autorisations du dossier.' }
})
$stop.Add_Click({ RequestStop })
$openFolder.Add_Click({
  try {
    $folder = if ($script:output -and (Test-Path -LiteralPath $script:output)) { Split-Path -Parent $script:output } else { Join-Path $script:job 'donnees' }
    if (Test-Path -LiteralPath $folder) { Start-Process explorer.exe -ArgumentList ('"' + $folder + '"') }
  } catch { $status.Text = 'Impossible dʼouvrir le dossier. Les fichiers restent conservés.' }
})
$form.Add_FormClosing({ param($sender, $eventArgs)
  if (Running) {
    $eventArgs.Cancel = $true
    [System.Windows.Forms.MessageBox]::Show('Lʼessai est en cours. Un arrêt a été demandé : attendez la fin avant de fermer.', 'Arrêt de lʼessai') | Out-Null
    RequestStop
  }
})
# CI smoke test only: create the window and close it, without starting a capture.
$guiTestTimer = $null
if ($env:ESSAI_ENREGISTREUR_GUI_SMOKE -eq '1') {
  $guiTestTimer = New-Object System.Windows.Forms.Timer
  $guiTestTimer.Interval = 1000
  $guiTestTimer.Add_Tick({ $guiTestTimer.Stop(); $form.Close() })
  $form.Add_Shown({ $guiTestTimer.Start() })
}
[void]$form.ShowDialog()
if ($null -ne $guiTestTimer) { $guiTestTimer.Dispose() }
$timer.Dispose(); $form.Dispose()
