#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
nodebin=../local-ic/private/runtime/node.exe
run(){ "$nodebin" stage.mjs "$@"; }
web=hy6rz-3qaaa-aaaae-qkxeq-cai
owner=l5tip-gixqe-nx6bo-alygr-oxm27-uzn7k-fksej-3flmv-zs7t3-qfg4z-pqe
confirm(){ local reply; read -r -p "Type $1 to $2 or Enter to stop: " reply; [[ "$reply" == "$1" ]] || exit 1; }
"$nodebin" test.mjs
[[ "${1:---check}" != --check ]] || exit 0
[[ "$1" == publish || "$1" == verify ]] || exit 2
version(){
 local answer k n result=''
 answer=$(icp canister call "$1" version '()' -n ic --query) || return 1
 for k in major minor patch; do
  [[ "$answer" =~ $k[[:space:]]*=[[:space:]]*([0-9]+) ]] || { echo "Cannot parse $answer" >&2;return 1; }
  n=${BASH_REMATCH[1]}
  result="${result:+$result.}$n"
 done
 echo "v$result"
}
tag=$(version "$web")
echo "Website static-site release $tag"
hashroot="${XDG_DATA_HOME:-$HOME/.local/share}/nice/state-hash/$tag"
export PATH="$hashroot/bin:$PATH"
if ! command -v state-hash >/dev/null; then
 [[ "$1" == publish ]] || { echo "Missing state-hash for $tag."; exit 1; }
 installer=(cargo)
 rustupbin=
 if command -v rustup >/dev/null || [[ -x "${CARGO_HOME:-$HOME/.cargo}/bin/rustup" ]]; then
  rustupbin=$(command -v rustup || echo "${CARGO_HOME:-$HOME/.cargo}/bin/rustup")
  confirm INSTALL "install isolated stable Rust and DFINITY state-hash-cli $tag"
  installer=("$rustupbin" run stable cargo)
 else
  ver=$(cargo --version 2>/dev/null || true)
  if [[ ! "$ver" =~ ^cargo[[:space:]]1\.([0-9]+)\. ]] || (( BASH_REMATCH[1] < 85 )); then
   echo "Rust 2024 requires Cargo 1.85 or newer. Install rustup in Ubuntu from https://rustup.rs and reopen the terminal."
   exit 1
  fi
  confirm INSTALL "install DFINITY state-hash-cli $tag using $ver"
 fi
 (
  unset RUSTC RUSTDOC RUSTUP_TOOLCHAIN
  if [[ -n "${rustupbin:-}" ]]; then
   export RUSTUP_HOME="$hashroot/rustup"
   "$rustupbin" toolchain install stable --profile minimal --no-self-update
  fi
  "${installer[@]}" --version
  "${installer[@]}" install --root "$hashroot" --git https://github.com/dfinity/certified-assets --tag "$tag" --locked state-hash-cli
 )
 [[ -x "$hashroot/bin/state-hash" ]] || { echo 'state-hash installation incomplete.';exit 1; }
fi
remote(){ curl -fsS --compressed --max-time 45 "https://$1.icp.net/" | sha256sum | cut -d' ' -f1; }
if [[ ! -e plan.json ]];then
 old=$(remote "$web")
 tr -d '\r' < ../app/design/publish.sh | grep -E "^(expected|preSupport|preDonation|preGuide|previous|prior)=$old$" >/dev/null || { echo 'Unrecognized live website. Stopping.';exit 1; }
fi
if [[ "$1" == publish ]]; then
 [[ "$(icp identity principal)" == "$owner" ]] || { echo 'Check active identity.';exit 1; }
 if [[ ! -e .icp/data/mappings/ic.ids.json ]]; then
  [[ ! -e creation.started ]] || { echo 'Reconcile previous creation before continuing.';exit 1; }
  run bootstrap
  icp cycles balance -n ic
  confirm CREATE 'create a separate proof site on ICP mainnet with 2T cycles plus fees'
  (set -C; echo started > creation.started)
  icp deploy nice_proof -e ic --cycles 2T
 fi
fi
id=$(run id | tr -d '\r')
echo "Independent URL https://$id.icp.net/"
[[ "$(version "$id")" == "$tag" ]] || { echo 'Checker and site need matching static-site versions.';exit 1; }
if [[ ! -e plan.json ]];then
 [[ "$(remote "$id")" == "$(sha256sum dist/index.html | cut -d' ' -f1)" ]] || { echo 'Unexpected initial checker page.';exit 1; }
fi
run prepare
expected=$(state-hash ./website/dist)
if [[ "$1" == publish ]];then
 run plan "$expected"
 if [[ ! -e receipt-id.json && ! -e nice-release-1.json ]];then
  [[ ! -e submission.started ]] || { echo 'Uncertain submission. Reconcile the log first.';exit 1; }
  confirm RECORD 'pin this initial website release in the public ICP log permanently'
 fi
 run anchor "$expected"
 checker=$(state-hash ./dist)
 echo "Independent checker state $checker"
 confirm CHECKER 'sync only the proof site'
 icp sync nice_proof -e ic
 run ready "$expected" "$checker"
 confirm PUBLISH 'sync the Nice site with the link to this proof'
 run ready "$expected" "$checker"
 (cd website && icp sync nice_app -e ic)
else
 checker=$(state-hash ./dist)
fi
run finish "$expected" "$checker"
[[ "$(remote "$web")" == "$(sha256sum website/dist/index.html | cut -d' ' -f1)" ]] || { echo 'Public page differs. Recheck with verify.';exit 1; }
[[ "$(remote "$id")" == "$(sha256sum dist/index.html | cut -d' ' -f1)" ]] || { echo 'Public checker differs. Recheck with verify.';exit 1; }
echo "Keep the checker state $checker with your release fingerprint."
