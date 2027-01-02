#!/usr/bin/env bash
# gamemaker 저장소의 에셋 묶음에서 그림과 소리를 다시 가져온다. 게임이 쓰는 것만 담는다.
#   bash tools/sync-assets.sh [gamemaker 저장소] [one_card 저장소]   (기본: 이 저장소와 나란히 있는 것)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
GM="${1:-../../../gamemaker}"
OC="${2:-../../../one_card}"
PACKS="$GM/gamemaker/core/packs"
[ -d "$PACKS/solitaire_art_baked" ] || { echo "카드 그림 묶음을 찾지 못했습니다: $PACKS/solitaire_art_baked" >&2; exit 1; }
[ -d "$OC/asset/img" ] || { echo "one_card 저장소를 찾지 못했습니다: $OC" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg 이 필요합니다 (배경 타일을 오리고, 클래식 카드를 WebP 로, 음악을 MP3 로 굽는다)" >&2; exit 1; }
PY="$(command -v python3 || command -v python || true)"
[ -n "$PY" ] && "$PY" -c 'import PIL' 2>/dev/null || { echo "Python 과 Pillow 가 필요합니다 (지희와 보희를 원화에서 오려 굽는다)" >&2; exit 1; }
rm -rf asset/img asset/snd asset/font asset/ui
mkdir -p asset/img asset/snd asset/font asset/ui

# 배경: 고스톱과 원카드의 판에 깔리는 128픽셀 타일을 시트에서 무손실로 오린다. 칸의 번호는 0 펠트, 2 나무다.
# 나무는 CSS 만 쓰므로 asset/ui 에 둔다(asset/img 의 것은 JS 의 표에도 담겨 두 번 들어간다).
tile() { ffmpeg -v error -y -i "$PACKS/$1" -vf "crop=128:128:$(($2 * 128)):0,format=bgra" -c:v libwebp -lossless 1 -compression_level 6 "$3"; }
tile hwatu_assets/hwatu_tiles_128.png 0 asset/img/bg_felt.webp
tile onecard_assets/onecard_tiles_128.png 0 asset/img/bg_blue.webp
tile hwatu_assets/hwatu_tiles_128.png 2 asset/ui/wood.webp
# 카드(그림·큰 숫자): 묶음 solitaire_art. 프리셀은 모두 앞면이라 뒷면은 가져오지 않는다.
cp "$PACKS/solitaire_art_baked/"cards_{art,big}.webp asset/img/
# 처음부터 쓰던 카드(클래식): 묶음 cards. 원본은 이 저장소의 img/ 다. 무손실 WebP 라 화소가 같다.
ffmpeg -v error -y -i "$PACKS/cards/cards_256.png" -vf format=bgra -c:v libwebp -lossless 1 -compression_level 6 -quality 100 asset/img/cards_classic.webp
# 시작 로고: index.html 의 <img> 하나만 쓰므로 asset/ui 에 둔다.
cp "$PACKS/solitaire_art_baked/logo_freecell.webp" asset/ui/logo.webp
# 단추의 아이콘: 묶음 ui_icons_art (256픽셀). 가장 크게 보이는 곳이 50픽셀 안팎이라 128픽셀로 줄인다. index.html 의 <symbol> 만 쓰므로 asset/ui 에 둔다.
for pair in new:new_game restart:restart undo:undo auto:auto_up pause:pause gear:gear exit:exit close:cancel back:back next:forward; do
  ffmpeg -v error -y -i "$PACKS/ui_icons_art/${pair#*:}.png" -vf "format=rgba,scale=128:128:flags=lanczos,format=bgra" -c:v libwebp -quality 90 -compression_level 6 "asset/ui/icon_${pair%%:*}.webp"
done
# 한 무늬를 다 모았을 때와 이겼을 때의 이펙트: 묶음 onecard_art
cp "$PACKS/onecard_art_baked/"art_fx_{star,suits}.webp asset/img/
# 지희와 보희: gamemaker 의 원화(묶음 ultrapdf_art_src)에서 바로 굽는다. 함께 나오는 표(helpers.json)는 쓰지 않는다.
"$PY" "$GM/tools/make_helper_art.py" asset/img --who jihee,bohee
rm asset/img/helpers.json
# 한글 글꼴(Noto Sans KR 의 부분 글꼴, OFL)
cp "$OC/asset/font/"{OFL.txt,kr-400.woff2,kr-700.woff2} asset/font/

# 소리: 카드는 원카드판, 내리치는 소리는 화투판
for n in play_1 play_2 draw shuffle deal error click finish win lose; do
  cp "$PACKS/onecard_assets/sounds/onecard_$n.wav" asset/snd/
done
for n in slap_1 slap_2 slap_3; do cp "$PACKS/hwatu_assets/sounds/hwatu_$n.wav" asset/snd/; done
# 음악은 길어서 MP3 로 굽는다. MP3 는 앞뒤에 침묵이 붙고 그 길이가 브라우저마다 달라, 통째로 되풀이하면 이음매가 튄다.
# 그래서 [곡의 끝 0.3초][곡][곡의 처음 0.3초] 로 이어 굽고, 게임은 그 안에서 꼭 한 바퀴 길이만 되풀이한다(src/sound.ts 의 MUSIC_LOOP).
M="$PACKS/onecard_assets/sounds/onecard_music_table.wav"
N=264599      # 곡의 길이(표본 수, 22050Hz). 바뀌면 MUSIC_LOOP 도 고친다
[ "$(ffprobe -v error -show_entries stream=duration_ts -of csv=p=0 "$M")" = "$N" ] || { echo "음악의 길이가 바뀌었습니다: MUSIC_LOOP 와 N 을 고치세요" >&2; exit 1; }
ffmpeg -v error -y -i "$M" -filter_complex "[0]asplit=3[a][b][c];[a]atrim=start_sample=$((N - 6615)),asetpts=PTS-STARTPTS[t];[c]atrim=end_sample=6615[h];[t][b][h]concat=n=3:v=0:a=1" \
  -c:a libmp3lame -b:a 64k -map_metadata -1 -fflags +bitexact -flags:a +bitexact asset/snd/onecard_music_table.mp3
echo "가져옴: 그림 $(ls asset/img | wc -l)장, 소리 $(ls asset/snd | wc -l)개, 글꼴 2벌 ($(du -sh asset | cut -f1))"
