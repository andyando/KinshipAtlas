$path = "G:\Kinship Atlas - Copy\tree-app\Primary GEDCOM\Ancestry_01112026.ged"
$lines = [System.IO.File]::ReadAllLines($path)

# Always-on typed events that are NOT 'custom' in the app: these are excluded.
$standardEvenTypes = @(
  'Travel', 'Membership', 'Biography', 'Award/Certificate/Honour/Medal', 'Religious',
  'Education', 'Occupation', 'Military Service', 'Military', 'Immigration', 'Emigration',
  'Naturalisation', 'Naturalization', 'Probate', 'Obituary', 'Census', 'Residence', 'Religion'
)

$rows = New-Object System.Collections.Generic.List[object]

for ($i = 0; $i -lt $lines.Count; $i++) {
  $line = $lines[$i]
  if ($line -match '^1 EVEN(?: ?(.*))?$') {
    $value = ($matches[1] -as [string]).Trim()
    $type = ''
    $j = $i + 1
    while ($j -lt $lines.Count -and $lines[$j] -notmatch '^[01] ') {
      if ($lines[$j] -match '^2 TYPE ?(.*)$') { $type = $matches[1].Trim(); break }
      $j++
    }
    # Skip the GEDCOM standard 'Y' value for a plain EVEN without TYPE (chi/unknown)
    if ($type -eq '') {
      # fall back to the inline value as the name when no TYPE exists
      $name = if ($value) { $value } else { '(no TYPE)' }
    }
    else {
      $name = $type
    }
    if ($standardEvenTypes -contains $name -or $standardEvenTypes -contains $value) { } else {
      $rows.Add([pscustomobject]@{
          Line      = $i + 1
          EventName = $name
          RawValue  = $value
          HasType   = ($type -ne '')
        })
    }
  }
}

$rows | Export-Csv -NoTypeInformation -Encoding UTF8 "G:\Git\Kinship_Experimental\tools\other-events.csv"

"Total candidate Other events: $($rows.Count)"
""
"By Event Name:"
$rows | Group-Object EventName | Sort-Object Count -Descending | ForEach-Object {
  "{0,6}  {1}" -f $_.Count, $_.Name
}
""
"Distinct names: $(($rows | Group-Object EventName).Count)"
"Missing TYPE: $(($rows | Where-Object { -not $_.HasType }).Count)"
