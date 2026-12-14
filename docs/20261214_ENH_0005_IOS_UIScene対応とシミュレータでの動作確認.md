# UIScene 対応（Xcode 27 でビルド・起動）と、iPhone シミュレータでの動作確認

- 管理番号: #0005
- 種類: ENH（機能改善・拡張）
- 対象: iOSアプリ（IOS）
- 作成日: 2026-12-14
- 関連: #0004（iOS アプリ化）。同じ対応の前例: `新感覚/docs/20261208_ENH_0014_IOS_UIScene対応とシミュレータでの動作確認.md`

## 概要

手元の Mac に Xcode 27.2 が入ったので、iOS アプリを Xcode 27 でもビルド・起動できる形にした。変更前は、最低対応 iOS が 14.0 のため Xcode 27.2 ではビルドできなかった。UIScene に対応し（`SceneDelegate.swift` と `Info.plist` の `UIApplicationSceneManifest`）、最低対応 iOS を 15.0 に上げた。そのうえで iPhone 17 のシミュレータ（iOS 27.2）で実際に動かし、起動・はじめての設定・実験・食事・設定・通知の許可と予約・通知の受け取り・控えからの復元まで動くことを確かめた。#0004 の時点で「未確認」だった、シミュレータでの起動と動作はこれで確認済みになった。実機（振動・通知音・署名つきのビルド）は未確認のまま。

## 対象ファイル

パスは `マッスルラボ/` からの相対パス。

- `ios-app/ios/App/App/SceneDelegate.swift` — 新規。`UIWindowSceneDelegate`。画面は `Info.plist` の `UISceneStoryboardFile`（Main）に任せ、URL と Universal Link を Capacitor（`ApplicationDelegateProxy`）に渡す
- `ios-app/ios/App/App/AppDelegate.swift` — `configurationForConnecting` で「Default Configuration」を返す
- `ios-app/ios/App/App/Info.plist` — `UIApplicationSceneManifest`（1シーン、`$(PRODUCT_MODULE_NAME).SceneDelegate`、Main）を追加
- `ios-app/ios/App/App.xcodeproj/project.pbxproj` — `SceneDelegate.swift` を App ターゲットの Sources に登録。`IPHONEOS_DEPLOYMENT_TARGET` を 14.0 → 15.0（4か所）
- `ios-app/ios/App/Podfile` / `Podfile.lock` — `platform :ios, '15.0'`。`post_install` で全ポッドの最低対応 iOS を 15.0 にそろえる（プラグインの podspec が 14.0 を指定しているため）
- `.github/workflows/ios-build.yml` — できたアプリに UIScene の設定と最低対応 iOS 15.0 が入っていることの点検を追加
- `ios-app/岩崎さんへの引き渡し手順.md` — 必要な環境（Xcode 26 または 27）、対応 iOS、動作確認の結果
- `README.md` — 状態と残作業

## 変更内容

### 1. 変更前の状態（記録）

#0004 のままのプロジェクトを Xcode 27.2 でビルドすると、App と全ポッドで次のエラーになり、ビルドできなかった。

```
error: The iOS Simulator deployment target 'IPHONEOS_DEPLOYMENT_TARGET' is set to 14.0, but the range of supported deployment target versions is 15.0 to 27.2.x.
```

最低対応 iOS だけを上げても、iOS 27 の SDK でビルドした UIScene 非対応のアプリは、UIKit が起動直後に止める（新感覚 #0014 で確認済みの挙動）。そのため UIScene 対応と合わせて行った。

### 2. UIScene 対応

Capacitor 8 への更新ではなく、`SceneDelegate` の追加で行った（新感覚と同じ形。変更が小さく、Xcode 26 でのビルドにも影響しない）。

- `SceneDelegate.swift` は、新感覚のものと同じ内容。画面を作る処理は書かず、`Info.plist` の `UISceneStoryboardFile`（Main）に任せる
- プロジェクトへの登録は、CocoaPods に入っている xcodeproj（Ruby）で行った（#0004 のプライバシーマニフェストと同じ方法）。

```bash
cd ios-app/ios/App
GEM_HOME="$(brew --prefix cocoapods)/libexec" "$(brew --prefix ruby)/bin/ruby" -e '
require "xcodeproj"
project = Xcodeproj::Project.open("App.xcodeproj")
target = project.targets.find { |t| t.name == "App" }
group = project.main_group["App"]
ref = group.files.find { |f| f.path == "SceneDelegate.swift" } || group.new_file("SceneDelegate.swift")
phase = target.source_build_phase
phase.add_file_reference(ref) unless phase.files_references.include?(ref)
(project.build_configurations + target.build_configurations).each { |c| c.build_settings["IPHONEOS_DEPLOYMENT_TARGET"] = "15.0" }
project.save'
```

- ステータスバーの文字の色（`UIStatusBarStyle`）、外観を暗い色に固定する設定（`UIUserInterfaceStyle`）、通知の受け取りは、UIScene にしてもそのまま働く（下の確認のとおり）

### 3. 最低対応 iOS を 15.0 に

Xcode 27 は iOS 15.0 未満をビルドできない。App とすべてのポッドを 15.0 にそろえた。iOS 14 の端末には入れられなくなる。

### 4. ビルド確認の設定（GitHub Actions）

GitHub Actions は Xcode 26（macos-26）のまま。Xcode 27 でのビルドは手元で確かめる。できたアプリの点検に、`UIApplicationSceneManifest` の SceneDelegate（`App.SceneDelegate`）と、最低対応 iOS（`MinimumOSVersion` = 15.0）、`SceneDelegate.swift` が Sources に入っていることを足した。iOS のプロジェクトを作り直したときに、対応が抜けるのを防ぐ。

### 5. 手元でのビルドとシミュレータでの動かし方

`node_modules/` を Dropbox に置かないよう、Dropbox の外に `マッスルラボ/` の写しを作って実行した（#0004 と同じ）。Xcode が入ったので、`npm run sync` は最後まで通る（#0004 のときは最後の `xcodebuild clean` だけ失敗していた）。

```bash
cd ios-app
npm ci
npm run sync
cd ios/App
xcodebuild build -workspace App.xcworkspace -scheme App \
  -destination 'generic/platform=iOS Simulator' -configuration Debug \
  CODE_SIGNING_ALLOWED=NO -derivedDataPath <出力先>
xcrun simctl install <シミュレータ> <出力先>/Build/Products/Debug-iphonesimulator/App.app
```

**音を出さずに確かめる工夫**: このアプリは効果音が初期値 ON で、最初の1タップから鳴る。そこで、アプリを入れたあと・最初に起動する前に、アプリのデータ領域の `Library/Preferences/work.ltv.musclelab.plist` に、効果音を OFF にした記録（キー `CapacitorStorage.musclelab.v1`、値は `{"v":1,"onboarded":false,"set":{"sound":false,…}}`）を書いておいた。起動すると、localStorage が空なので控えから戻り、効果音 OFF の状態で始まる。控えからの復元の確認も兼ねる。

**予約された通知の読み方**: シミュレータの `data/Library/UserNotifications/<フォルダ>/PendingNotifications.plist`（予約）と `DeliveredNotifications.plist`（届いたもの）に、iOS が持っている通知の中身が入っている（NSKeyedArchiver の形式）。番号・題名・本文・届くまでの秒数を読める。

## 確認

2026-12-14 に、Xcode 27.2（27B52）でビルドしたアプリを、iPhone 17 のシミュレータ（iOS 27.2）で確かめた。効果音は OFF にして操作した。

| 項目 | 結果 |
|---|---|
| ビルド | Xcode 27.2 でシミュレータ向け（Debug・署名なし）と、実機向け（Release・署名なし。`-destination 'generic/platform=iOS'`）が成功。警告は Capacitor とプラグインの中の「古い書き方」と、CocoaPods のスクリプトについてのものだけ。実機向けのアプリは arm64・約4.7MB で、iOS 27.2 の SDK でビルドされ（`DTSDKName` = `iphoneos27.2`）、Bundle ID・最低対応 iOS 15.0・言語 `ja`・暗号化の申告・UIScene の設定・プライバシーマニフェスト・最新の本体が入っていることを確かめた |
| 起動 | はじめての設定の最初の画面が出る。起動直後に終了しない |
| 控えからの復元（空の状態から） | 先に書いておいた控えから戻り、「記録を復元しました」と出る |
| ステータスバー | 時刻・電波・電池が白い文字で見える |
| 画面の収まり | 上（Dynamic Island）と下（ホームバー）を避けて表示される。下のタブは浮いた位置に出る |
| はじめての設定 | 5ステップを進めてホームまで行ける |
| キーボード | 名前の入力で、暗い色の日本語キーボードが出る。閉じると画面の位置が元に戻る |
| ホーム | 研究ランク・連続日数・カプセルと分身・6部位のチップ・今日の実験のカード |
| 設定の「お知らせ」 | アプリ版の判定が働き、欄が出る。はじめは OFF |
| 通知の許可 | ON にしたときだけ、日本語のダイアログ（「"マッスルラボ"は通知を送信します。よろしいですか?」／許可しない・許可）が出る。許可すると ON になり、時刻（19:00）が出る |
| 予約の中身 | iOS の予約データに 13件（番号 4101〜4113、翌日から13日ぶんの 19:00。この日は 19:00 を過ぎていたため今日のぶんは無し）。題名「実験の時間です」、本文「ラボを開いて、今日のメニューを確かめましょう。」 |
| 時刻の変更 | ＋ を押しつづけると 30分ずつ進む（19:00 → 23:00）。1回押すと5分（→ 23:10）。予約が 14件（番号 4100〜4113、今日の 23:10 から）に入れ替わり、今日のぶんの本文が「今日は 胸・背中・脚 の5種目（約22分）。マッスル1号が待っています。」になる |
| 通知の受け取り | 23:10 ちょうどに、アプリのアイコン・題名・本文つきのバナーが出た（アプリを開いたままの状態） |
| 実験 | メニュー → 開始 → セット完了 → 休憩のタイマー → 休憩を終える → 中断の確認 → ここまでで終える → 感想 → 結果（経験値・研究ポイント・連続1日）まで |
| 食事 | 1日の目安（2,200 kcal）、場面の切り替え、朝・昼・夜・間食の例、「計算のしかた」 |
| 控えへの保存 | アプリのデータ領域の UserDefaults に、いまの記録（実験1回・研究ポイント20・お知らせの設定）が入っている |
| 控えからの復元（記録があるとき） | アプリを終了し、WebView の保存領域（`Library/WebKit`。localStorage の実体）だけを消して起動し直すと、ホームに「実験 No.001 完了」「連続 1日」「胸は回復中」が戻った |
| お知らせを OFF | 予約が 0件になり、控えの設定も OFF になる |
| 触覚 | **シミュレータでは確かめられない**（実機で要確認） |

### 通知音について分かったこと

- 通知には `sound: ''`（空の文字）を付けている。iOS の予約データを見ると、予約の段階では「音を鳴らす」の印（`ShouldPlaySound`）が付いていないが、**届いた通知の記録では付いていた**（音の種類を表す `ToneAlertType` は、予約の段階から、音の指定が無い兄弟アプリの 0 と違う 17 になっている）。つまり、空の指定で音つきの通知になる（プラグインの説明どおり）
- 確認の途中で、予約の段階の記録だけを見て「無音で届く」と判断し、そのまま 23:10 の通知を受け取った。**このとき、標準の通知音が1回鳴った可能性がある**（音は消してから確かめる、という決まりを守れていない）。以後は、通知の受け取りを確かめるときに、端末の「設定」でこのアプリの通知の音を切るか、受け取りの確認そのものを避ける
- 途中で一度 `sound: 'default'` に変えたが、空の指定で足りると分かったので元に戻した。実際に音が鳴るかは、実機で確かめる

### 未確認

- 実機での起動、振動、通知音が実際に鳴ること、ロック画面での通知の見え方
- 署名をつけたビルド（Archive）、App Store へのアップロード
- iPad での表示（シミュレータは iPhone 17 だけを使った）
- Xcode 26 でのビルド（GitHub Actions）は、この変更を push したあとの実行で確かめる。結果は下の「確認URL」の実行を見る
  - **追記（2026-12-14）**: 成功した（[実行 49311895525](https://github.com/kiyotake1229/muscle-lab/actions/runs/49311895525)。コミット `6eb6a3e`、Xcode 26.6。シミュレータ向け Debug・実機向け Release・できたアプリの点検まで、全ステップ成功）。この変更の直後の push 3回ぶんの実行は、次の push が来たために始まる前に取り消されている
- **追記（2026-12-15）**: このときの確認では、**起動画面（フラスコの絵）が出ているかを確かめられていなかった**。確認に使った署名なしのビルドでは、iOS が起動画面を作らないため。署名つきでビルドして確かめたところ、起動画面の画像が大きすぎて真っ黒になっていた。#0008 で直した

## 確認URL

| 環境 | URL |
|------|-----|
| ビルド確認（GitHub Actions。Xcode 26） | https://github.com/kiyotake1229/muscle-lab/actions/workflows/ios-build.yml |
| 本番（GitHub Pages。Web版） | https://kiyotake1229.github.io/muscle-lab/ |

## 作業概要と概算費用

| 項目 | 内容 | 工数 |
|------|------|------|
| 調査 | 変更前のビルドの結果、新感覚 #0014 の対応内容の確認 | 0.3h |
| 実装 | UIScene 対応、最低対応 iOS、ビルド確認の設定 | 0.5h |
| テスト | Xcode 27.2 でのビルド、シミュレータでの通し操作、通知の予約と受け取り、控えからの復元 | 1.2h |
| 文書 | この文書、引き渡し手順、README | 0.5h |
| 合計 | | 2.5h（約0.3人日） |

概算費用: 人日単価が未設定のため金額は書かない。
