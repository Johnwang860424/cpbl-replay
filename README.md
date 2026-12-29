# 中職 3D 逐球重播

用野球革命的公開逐球資料，在瀏覽器裡以 3D 重播中職比賽。開啟後依序播放 2026 台灣大賽第 4 戰的 14 個關鍵打席（連標題卡約 5 分鐘），也可以切到整場模式（352 球，連標題卡約 22.6 分鐘），或從勝率曲線、選單跳到任一打席，每個打席逐球呈現，包含盜壘、牽制與暴投推進。傳球沒有紀錄，所以不演出。網址參數 `?pa=` 指定打席，`?mode=full` 為整場模式，`?game=CPBL-2026-TaiwanSeries-G2` 可換成第 2 戰（有全壘打）。

- **紀錄資料**：球種、球速、進壘點、落點分區、比分、勝率。
- **示意**：球路弧線、球員動作、跑位、球場外觀。

## 架構

| 目錄 | 內容 |
|---|---|
| `pipeline/` | 把原始 JSON 轉成逐球時間軸，並推算每位跑者的位置 |
| `blender/` | 用腳本產生球員模型、裝備、動作，以及大巨蛋與烘焙光影 |
| `web/` | Three.js 播放器 |

## 執行

需要 Python 3、Node.js 26、Blender 5.3。

```bash
# 1. 比賽資料：從 rebas.tw-open-data 的 release 下載 2026 年各 zip，
#    把單場 JSON（檔名含 `-G數字`，不含彙總的 `OpenData.json`）解壓到 data/raw/<任意資料夾>/
python pipeline/convert.py data/raw web/public/games --write TaiwanSeries-G4

# 2. 模型：把 Mixamo 的 FBX 放到 assets/mixamo/（檔名見 blender/build_player.py）
cd web && npm install && cd ..
bash blender/build.sh      # 球員
bash blender/stadium.sh    # 球場，含光影烘焙（加 quick 可快速預覽）

# 只有加入新球員時才需要：分配固定外觀，讓同隊球員容易分辨
cd web && node ../pipeline/assign-looks.mjs && cd ..
# 加入新比賽時，把左投野手（throws）和整場只跑壘的人的打擊邊（bats）連同來源補進 web/src/hands.json，查不到的當右投、右打
# 轉出的比賽預設不會進 git；要公開新比賽，在 .gitignore 加一行 !web/public/games/<檔名>.json 放行，再提交

# 3. 播放器
cd web && npm run dev
```

`web/src/plan.ts` 只負責計算：球落在哪、誰去接、每位跑者跑到哪。`atbat.ts` 把一個打席剪成一球一景：打進場的是 `play.ts`，其餘是 `quiet.ts`，共用部分在 `stage.ts`，它安排人員、時間和兩種場面都用到的跑壘，其餘交給各個部分：腳步和跑步的姿勢 `footwork.ts`、投手 `pitcher.ts`、捕手 `catcher.ts`、主審 `umpire.ts`、揮棒 `swing.ts`、放掉的球棒 `droppedbat.ts`、再見慶祝 `party.ts`、名牌 `nametags.ts`、好球帶 `strikezone.ts`、畫出來的球和球路 `ball.ts`。播放的狀態（時間、播放或暫停、精華或整場、標題卡、目前的打席）只由 `playback.ts` 改變，按鈕、按鍵、選單和勝率曲線（`controls.ts`）都向它提出要求；畫質切換在 `quality.ts`，載入在 `loading.ts`，`main.ts` 把各部分接起來並畫每一格。鏡頭的擺放、主光和陰影在 `director.ts`；用哪個鏡頭由場面決定。記分板、字幕、進壘點面板、標題卡、選單和短訊息的內容，連同大螢幕和燈條的文字，在 `panels.ts`，球隊的顏色在 `teams.ts`。球員怎麼做出來（材質、球衣、裝備）在 `player.ts`，怎麼擺姿勢在 `puppet.ts`。球的飛行、球種和共用的小函式在 `flight.ts`、`pitchtypes.ts`、`maths.ts`。要檢查全季打席：

```bash
python pipeline/convert.py data/raw <暫存資料夾> --write CPBL
node pipeline/check-plans.mjs <暫存資料夾>
```

`convert.py` 每次都會驗證全部比賽，並列出無法對上的打席數。

要看改動影響了哪些打席，在 `web/` 執行 `npm run compare`（和 `main` 比）或 `npm run compare <commit>`，再打開它顯示的網頁，在主控台輸入：

- `await start('compare')`：在背景執行 `tools/compare.js`，把兩版對齊到同一球的同一刻再比。
- `await start('layout')`：在背景執行 `tools/layout.js`，比較面板的位置，約一分半鐘。
- `await start('controls')`：在背景執行 `tools/controls.js`，先後在新舊兩版按同樣的按鈕、按鍵、選單和勝率曲線，也切換畫質，逐格比較面板、按鈕、網址、鏡頭、人和球的位置等（不含畫出來的畫面，見工具開頭），約兩分二十秒。時間由工具控制，不受電腦快慢影響。`main` 和自己比時沒有任何差異，所以列出來的都要解釋；`tried again` 列出重跑過的部分和原因。
- `await start('motion')`、`'catching'`、`'gear'`、`'batting'`：在背景先後檢查新舊兩版的全身動作、捕手接球、裝備、打者。怎麼看結果見下。
- `await start('sheet')`：先設 `window.__sheet`（見工具開頭），把同一時刻的舊版（左）和新版（右）並排在一張畫面裡，`__sheetOff()` 關掉。
- `await start('motion', 'new')`：只跑新版，`motion`、`catching`、`gear`、`batting`、`sheet` 都可以。
- `result()`：隨時查進度、結果或錯誤。
- 在命令列等結果：`curl http://127.0.0.1:4810/result`，等到最後啟動的檢查結束，印出和 `result()` 相同的內容。還沒啟動過檢查，或網頁中途關掉、重新整理（約 10 秒後，偶爾約 30 秒），會說明並結束。
- `await rebuild()`：改完程式後重建新版，不必重啟。建置失敗會說明原因，並保留上一個可用的版本；檢查進行中不能重建，網頁中途關掉或重新整理後也要等約 10 秒。

模型重建過時，舊版要用它自己的模型，差異才看得到：把舊版的模型檔以 R2 上的檔名（帶指紋，就是當時 `assets/upload/` 裡的檔案）放進 `assets/models/`。少了任何一個，兩版就都用目前這套模型，並在啟動時說明。

平常用 4810 埠，被占用時會報錯，不會自動換。要用別的埠，設環境變數 `PORT`：PowerShell 是 `$env:PORT = 4820; npm run compare`，bash 是 `PORT=4820 npm run compare`。

`motion`、`catching`、`gear`、`batting` 的結果，以「哪種問題、發生在誰身上」為單位比對：

- `NOT CHECKED`：沒查到的部分，應該是 `none`。
- `only in the new version`：只有新版有的問題，每行寫次數和位置：有數值時寫最嚴重的數值和它在哪一球，否則寫第一次在哪一球。
- `more often or worse in the new version`：新版次數較多或數值較大的，新舊並排；是好是壞由你判斷。
- `how many others`：其餘只寫總數（和舊版相同、較輕、只有舊版有）。

清單較長時只列每種問題的前 8 個，完整的在 `window.__compared`；兩個版本中工具各自回傳的內容在 `window.__found`，`catching` 的 `most`、`steps`、`reached`、`batting` 的 `most` 和 `motion` 的 `feet` 只在那裡。加上 `'new'` 時，給的是該工具貼上執行時的結果（`motion` 依比賽分開）。工具在舊版跑不起來時，說明原因並給出新版的結果。

要換比賽、尺寸或畫質，先設好 `window.__games`、`window.__sizes`、`window.__quality`（`'low'` 或 `'high'`；`gear` 和 `sheet` 預設高畫質，`motion`、`catching`、`batting` 預設輕量版；`compare` 和 `controls` 也預設輕量版，`layout` 固定用輕量版）。其他設定見工具開頭。同一頁第二次執行檢查時，網頁會先自己重新載入。執行時把網頁留在最前面。工具也可以照舊整份貼上執行：`compare`、`layout` 和 `controls` 貼在比較頁，其餘貼在開發伺服器或 `/old/`、`/new/` 的頁面。

要看球場像不像實體，把 `tools/photo.js` 貼在開發伺服器的頁面（網址加 `&t=0`）執行：上面是大巨蛋 2023 年 11 月的照片（轉成一般鏡頭），下面是網頁從同一個相機位置拍的畫面，並回傳壘包、投手丘、標竿和牆在兩邊差多少。看哪張照片、朝哪裡看、要不要畫上平面圖的線，用 `window.__view`、`window.__look`、`window.__lines` 設定，見工具開頭。照片每次都直接從維基共享資源讀取，需要網路；不要下載後放進 git。

只在本機、不在 git 裡的比賽（`web/public/games/`），兩版都讀得到。`layout` 預設會看其中兩場字幕和隊名最長的，`CPBL-2026-Challenge-G4` 和 `CPBL-2026-G101`；本機沒有時照樣檢查其餘的，並列在 `MISSING GAMES`。要補上，用上面的 `convert.py` 加 `--write Challenge-G4`、`--write 2026-G101` 轉出，再 `await rebuild()`。`.gitignore` 會擋住它們，不會被提交。

推送檢查和這個指令本身的測試是 `npm test`，也會確認 `tools/` 的每個檔案都能解析，以及平面圖（`web/src/outline.ts`）的全壘打牆、矮牆、草皮邊緣、標竿和內野弧線符合公開的距離和照片量到的位置，每一層看台的座位、走道和光影位置都由它自己的設定決定，看台的位置、高度和座位數符合照片和公布的數字、彼此不重疊、都在建築以內，**灰牆**到屋頂邊緣的高度也是，全壘打落在看得到的那一排、途中不穿過任何東西，比較頁開著時也能執行。

## 授權與來源

- 比賽資料：[野球革命 rebas.tw Open Data](https://github.com/rebas-tw/rebas.tw-open-data)，ODC-By。
- 場地尺寸：公開資料，和從臺北市政府的兩張照片量到的位置（維基共享資源 [`Interior_of_Taipei_Dome_20231118_01.jpg`](https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_01.jpg)、[`_02.jpg`](https://commons.wikimedia.org/wiki/File:Interior_of_Taipei_Dome_20231118_02.jpg)，授權 Attribution）。照片不在這個 repo，網站也沒有用到。
- 人物模型與動作：Adobe Mixamo。原始檔與由它產生的模型都不放在這個 repo。

`web/public/glow.bin` 是球場在頭盔上的反射，已預先模糊好；改過球場後用 `tools/envmap.js` 重新產生。載入各階段的時間可在瀏覽器主控台用 `performance.getEntriesByType('mark')` 查看。

觸控裝置預設載入輕量版（`player-lite.glb`、`stadium-lite.glb`，在 `web/` 執行 `node ../blender/lite.mjs` 產生），控制列可切換並會記住；播放太慢時會自動退回。`?q=low`、`?q=high` 可強制指定。

## 部署

模型檔含有 Mixamo 的作品，可以在網站上展示，但不能當成檔案散布，所以不在 repo 裡。`web/models.json` 記錄每個檔案的指紋，建置時由 `web/models.mjs` 從儲存空間（Cloudflare R2）下載並核對。

1. 在 `web/` 執行 `npm run models:pack`，把 `assets/upload/` 的檔案全部上傳到 R2 的 bucket 最上層。
2. Cloudflare Pages 連接 repo：根目錄 `web`、建置指令 `npm run build`、輸出目錄 `dist`，環境變數 `MODELS_URL` 填 bucket 的公開網址。

重建模型後重做第 1 步，並提交 `models.json`。檔名帶有指紋，舊檔不用刪。
