# Reads the text in pictures with the text recognition that comes with Windows. Nothing leaves the computer.
# $From names a text file with one picture per line. Each picture gives one line of JSON: [text, x, y, width, height] per word.
param([string]$From)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$one = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Wait-For($work, $type) { $t = $one.MakeGenericMethod($type).Invoke($null, @($work)); $null = $t.Wait(-1); $t.Result }

$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages[0]) }
if (-not $engine) { throw 'no text recognition' }
foreach ($file in [IO.File]::ReadAllLines($From)) {
  $f = Wait-For ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
  $s = Wait-For ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $d = Wait-For ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $b = Wait-For ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $r = Wait-For ($engine.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
  $words = New-Object System.Collections.ArrayList
  foreach ($l in $r.Lines) { foreach ($w in $l.Words) { $q = $w.BoundingRect; $null = $words.Add(@($w.Text, [math]::Round($q.X, 1), [math]::Round($q.Y, 1), [math]::Round($q.Width, 1), [math]::Round($q.Height, 1))) } }
  $b.Dispose(); $s.Dispose()
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $words -Compress -Depth 3))
}
