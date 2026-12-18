# usage (repo root): powershell -File prune-lint.ps1 <dirPrefix like src/app/admin/tools/isp-tracker>
param([string]$Dir)
$out = npx next lint --dir src --quiet 2>&1 | Out-String
$cur=$null; $items=@{}
$esc=[regex]::Escape($Dir)
foreach($l in ($out -split "`r?`n")){
  if($l -match "^\./($esc/[^\s]+)"){ $cur=$Matches[1]; if(-not $items[$cur]){$items[$cur]=@()}; continue }
  if($cur -and $l -match '^(\d+):(\d+)\s+Error: ''(\w+)'' is (assigned a value|defined) but never used'){ $items[$cur]+=[pscustomobject]@{line=[int]$Matches[1];name=$Matches[3]} }
  elseif($l -match '^\./'){ $cur=$null }
}
foreach($f in $items.Keys){
  $path=(Resolve-Path $f).Path
  $raw=[IO.File]::ReadAllText($path); $eol= if($raw.Contains("`r`n")){"`r`n"}else{"`n"}
  $lines=[System.Collections.Generic.List[string]]($raw -split "`r?`n")
  $remove=@()
  foreach($it in ($items[$f] | Sort-Object line -Descending)){
    $i=$it.line-1; $t=$lines[$i]
    if($t.Trim() -eq "$($it.name),"){ $remove+=$i }
    else { $lines[$i] = [regex]::Replace($t, "(?<![\w])$($it.name)(?![\w])\s*,?\s*", '', 1) }
  }
  foreach($i in ($remove | Sort-Object -Descending)){ $lines.RemoveAt($i) }
  $res = $lines | Where-Object { $_ -notmatch '^import (type )?\{\s*\} from' }
  [IO.File]::WriteAllText($path, ($res -join $eol), (New-Object Text.UTF8Encoding($false)))
  "$f : $($items[$f].Count) pruned"
}
$rest = $out | Select-String -Pattern 'Error' | Where-Object { $_.Line -notmatch 'never used' }
if($rest){ "OTHER LINT ERRORS:"; $rest | Select-Object -First 15 | ForEach-Object { $_.Line } }
