# Draws the M logo (same shape as LOGO_PATH in src/icons.tsx) into the installer and web app icons.
# Run from the project root: .\scripts\icons.ps1
Add-Type -AssemblyName System.Drawing
$pts = @(3,21, 3,3, 7.5,3, 12,9.5, 16.5,3, 21,3, 21,21, 16.5,21, 16.5,10.5, 12,17, 7.5,10.5, 7.5,21)
function Draw($size, $out) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#0b0c10'))
  $k = $size / 32
  $poly = for ($i = 0; $i -lt $pts.Count; $i += 2) { New-Object System.Drawing.PointF ((4 + $pts[$i]) * $k), ((4 + $pts[$i + 1]) * $k) }
  $g.FillPolygon((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#6cb6ff'))), [System.Drawing.PointF[]]$poly)
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
New-Item -ItemType Directory -Force public\icons | Out-Null
Draw 512 (Join-Path $PWD 'build\icon.png')
foreach ($s in 180, 192, 512) { Draw $s (Join-Path $PWD "public\icons\icon-$s.png") }
