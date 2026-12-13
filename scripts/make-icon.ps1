Add-Type -AssemblyName System.Drawing

$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::Transparent)

$rect = New-Object System.Drawing.Rectangle(16, 16, 480, 480)
$radius = 110
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$d = $radius * 2
$path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
$path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
$path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
$path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
$path.CloseFigure()

$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  $rect,
  [System.Drawing.Color]::FromArgb(255, 79, 124, 247),
  [System.Drawing.Color]::FromArgb(255, 124, 77, 255),
  45.0)
$g.FillPath($brush, $path)

# 底部波浪装饰
$wavePath = New-Object System.Drawing.Drawing2D.GraphicsPath
$wavePath.AddBezier(16, 380, 150, 320, 300, 440, 496, 370)
$wavePath.AddLine(496, 496, 16, 496)
$wavePath.CloseFigure()
$waveBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46, 255, 255, 255))
$g.SetClip($path)
$g.FillPath($waveBrush, $wavePath)
$g.ResetClip()

$family = New-Object System.Drawing.FontFamily("Microsoft YaHei UI")
$font = New-Object System.Drawing.Font($family, 268, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$format = New-Object System.Drawing.StringFormat
$format.Alignment = [System.Drawing.StringAlignment]::Center
$format.LineAlignment = [System.Drawing.StringAlignment]::Center
$textRect = New-Object System.Drawing.RectangleF(0, 8, $size, $size)
$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$g.DrawString("题", $font, $white, $textRect, $format)

$g.Dispose()
$root = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force -Path "$root\build" | Out-Null
$bmp.Save("$root\build\icon.png", [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

Write-Output "icon saved"
