# Freecell
Freecell game

![screen_shot](https://github.com/chobocho/freecell/blob/master/doc/screen_shot.png)
![screen_shot](https://github.com/chobocho/freecell/blob/master/doc/android_screenshot.jpg)

# How to make

- 웹 게임: `./build.sh` → `release/index.html` ([설명](src/webgame/README.md))
- 안드로이드 앱: `./build-android.sh` (Windows: `build-android.bat`) → `output/`. 빌드할 때 그레이들이 `git pull`로 최신본을 받아 웹 게임을 만들고 앱에 넣습니다(안드로이드 스튜디오에서 빌드해도 같음). `--release`는 스토어용 AAB, `--all`은 둘 다

# 1. Strecture

## 1.1 Class diagram of Freecell
![classdiagram](https://github.com/chobocho/freecell/blob/master/doc/classdiagram.png)

## 1.2 Full diagram

# 2. GUI
![gui_guide](https://github.com/chobocho/freecell/blob/master/doc/gui_guide.png)

