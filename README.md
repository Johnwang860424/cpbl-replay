# 中職 3D 逐球重播

用野球革命的公開逐球資料，在瀏覽器裡以 3D 重播中職比賽。目前可播放 2026 台灣大賽第 4 戰的再見安打。

- **紀錄資料**：球種、球速、進壘點、落點分區、比分、勝率。
- **示意**：球路弧線、球員動作、跑位、球場外觀。

## 架構

| 目錄 | 內容 |
|---|---|
| `pipeline/` | 把原始 JSON 轉成逐球時間軸，並推算每位跑者的位置 |
| `blender/` | 用腳本產生球員模型、裝備、動作，以及大巨蛋與烘焙光影 |
| `web/` | Three.js 播放器 |

## 執行

需要 Python 3、Node.js、Blender 5.3。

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

# 3. 播放器
cd web && npm run dev
```

球場平面尺寸只定義在 `web/src/outline.ts`，網頁與 Blender 共用。

`convert.py` 每次都會驗證全部比賽，並列出無法對上的打席數。

## 授權與來源

- 比賽資料：[野球革命 rebas.tw Open Data](https://github.com/rebas-tw/rebas.tw-open-data)，ODC-By。
- 人物模型與動作：Adobe Mixamo。原始檔與由它產生的模型都不放在這個 repo。
