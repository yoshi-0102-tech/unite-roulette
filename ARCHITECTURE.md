# ARCHITECTURE — unite-roulette

<!-- 勉強用の技術まとめ。「何を使っているか(事実)」と「なぜ選んだか(判断)」を分けて書く -->
<!-- 根拠がコード・STATUS.md・git log から確認できない推測には「(推測)」を付ける -->

- 一言でいうと: ポケモンユナイトのチーム編成（ポケモン＋技）をランダム抽選する、バックエンドを持たない静的Webアプリ
- 種別: Web アプリ（SPA）
- 更新日: 2026-07-28

## 技術スタック

| レイヤ | 技術 | 選定理由(なぜこれか) | 代替案と見送り理由 |
| --- | --- | --- | --- |
| 言語 | TypeScript | エディタ補完・型チェックで入力ミスを防ぐため（`data/types.ts` のコメントに明記）。 | JavaScript のみ（推測・見送り: 型のない自由記述はミス検知できないため不採用） |
| フレームワーク / 主要ライブラリ | React 19 + Vite 8 | 依存は React のみで、抽選・保存・紙吹雪は標準API（`Math.random`, `localStorage`, `Blob`, `FileReader`, Canvas API）で自作し外部依存なし（CLAUDE.md に明記）。MVPを素早く作る用途に Vite の高速な dev server がマッチ（推測）。 | 状態管理ライブラリ（Redux/Zustand等）: Appで共有する業務データは `pokemon` 配列に限られ、その他は抽選画面内のローカルstateで完結するため `useState` + `props` で十分と判断（推測）。Next.js等のフレームワーク: SSR/ルーティング不要な単一画面アプリのため過剰（推測） |
| データ保存 | ブラウザ `localStorage`（ポケモン／プレイヤー名／除外ID／履歴）＋ 初期データ `src/data/pokemon.json` をビルド時に同梱 | バックエンドを持たずに、編集内容・利用設定・直近5件の履歴を次回も使えるようにするため。ポケモンデータの正はlocalStorageとし、`pokemon.ts` の `SEED_POKEMON` は初期値・リセット先として扱う。保存データはバージョン管理（`DATA_VERSION`）し、seed更新時に古い保存データを自動破棄することで、公開後も更新を訪問者に届ける。 | サーバー＋DB（Firebase等）: 個人利用のMVPには過剰でホスティング費用も発生するため見送り（推測）。IndexedDB: 保存量・構造ともシンプルなJSONで足りるため `localStorage` で十分と判断（推測） |
| 外部 API / サービス | なし（完全クライアント完結） | 抽選ロジックは純粋関数（`lib/draw.ts`）としてDOM/Reactからも外部APIからも独立させ、テストしやすさを優先（CLAUDE.mdに明記）。 | 該当なし |
| ビルド / 実行基盤 | Vite（`tsc -b && vite build`）→ Vercel（静的ホスティング、`main` push で自動デプロイ） | ビルド成果物が静的ファイルのみで、Vercelの無料枠・GitHub連携での自動デプロイと相性が良い（推測）。 | GitHub Pages / Cloudflare Pages: README のロードマップに検討先として記載があったが、実際は Vercel を採用（CLAUDE.mdに明記。選定理由の記録なし・推測） |
| Lint | oxlint | 高速なRust製リンターとして採用（推測、選定理由の記録は見当たらず） | ESLint: 標準的だが oxlint より低速なため見送りと推測（推測） |

## システム構成図

![システム構成図](docs/architecture/system.svg)

- **App.tsx**: 画面間で共有する `pokemon` 配列を一元管理し、変更のたびに `storage.ts` 経由で `localStorage` へ保存する。タブ切り替えで `Roulette` / `Editor` を出し分け、ルーティングライブラリは使わない。
- **Roulette.tsx**: 人数・プレイヤー名・ロール指定・抽選モード・除外ID・抽選結果・履歴など、抽選画面固有のstateを管理する。抽選と振り直しを `lib/draw.ts` に委譲し、タイマーによる段階確定、3Dフリップ、紙吹雪、結果位置へのスクロールを制御する。
- **BanPanel.tsx**: 味方のBAN投票結果を表示し、試合開始後に判明した相手の確定BANだけを試合単位で入力・反映する。相手BANは永続除外と分離し、`localStorage`には保存しない。
- **ExcludePicker.tsx**: ポケモン名の検索とロール別チェックリストにより、未所持キャラなどの除外対象を選択する。
- **History.tsx**: `localStorage` に保存した直近5件の抽選結果を表示し、履歴の全削除を受け付ける。
- **Confetti.tsx**: Canvas APIと`requestAnimationFrame`で、カード確定時の紙吹雪を描画する。
- **Editor.tsx / LatestList.tsx**: ポケモン・技データの追加／編集／削除、JSONの書き出し・読み込み、初期データへのリセット、および最新実装キャラの収録状況表示を担当する。
- **lib/draw.ts**: React・DOMに依存しない抽選関数群。`drawTeam()`は制約の厳しい枠から探索して成立する編成を割り当て、ロール制約とチーム内重複排除、`linkedMoves`・`freeMoves`を扱う。`drawBanCandidates()`は仮チームと重複しないポケモンまたは「BANしない」を味方BAN枠ごとに抽選し、`redrawBannedSlots()`は相手にBANされた枠だけの一括再抽選を担う。
- **lib/storage.ts**: ポケモン・除外ID・履歴の`localStorage`読み書き、バージョン不一致・壊れたJSONに対するフォールバック、JSONファイルの書き出し・読み込みを担当する。プレイヤー名の保存は`Roulette.tsx`内で行う。

## データフロー

![データフロー](docs/architecture/dataflow.svg)

代表ユースケース「抽選する」の流れ:

1. 起動時に `App.tsx` が `loadPokemon()` を呼び、`localStorage` に妥当なデータがあればそれを、無ければ `SEED_POKEMON`（`pokemon.json` 由来）を初期状態にする。
2. 利用者が `Roulette.tsx` で抽選モード、人数、プレイヤー名、枠ごとのロール指定、必要に応じて除外対象を設定し、「🎲 抽選する」を押す。
3. 「キャラ＋わざ」「キャラのみ」では、除外IDを取り除いた候補を `drawTeam(pool, slots)` に渡す。関数は枠ごとに未使用かつロール条件に合うポケモンを選び、必要な技構成も決定する。候補が0件なら `ok:false` でエラー理由を返す。
4. 「型のみ」では `drawRoles(slots)` が指定済みロールを保ち、おまかせ枠のロールを決定する。
5. 成功時は結果を `results` state に反映し、`intervalRef` / `timeoutsRef` で管理するタイマーで1人ずつパラパラ演出しながら確定表示する。新規抽選、モード変更、アンマウント時にはタイマーを解除する。
6. 全枠の確定後、表示に必要な最小限のスナップショットを履歴の先頭へ追加し、直近5件を `localStorage` に保存する。枠ごとに振り直した場合は、画面上の結果と最新履歴を同時に更新する。
7. BANありの場合は、仮チームと重複しないポケモンまたは「BANしない」を1〜3枠の味方BANとして表示する。試合開始後に相手BANを入力すると、BANに該当した枠だけを、他枠・永続除外・味方BAN・相手BANを除いて一括再抽選し、最新履歴を最終編成へ更新する。

## 実行環境・起動方法

- 起動方法:
  ```bash
  npm install
  npm run dev     # http://localhost:5173
  npm run build   # tsc -b && vite build（dist/ を生成）
  npx tsc -b      # 型チェックのみ
  ```
- 必要な環境変数・認証情報: なし（外部APIを一切使わないため）
- データの保存先: 利用者ブラウザの `localStorage`。キーは `unite-roulette:pokemon`（ポケモン）、`unite-roulette:players`（プレイヤー名）、`unite-roulette:excluded`（除外ID）、`unite-roulette:history`（直近5件）。ビルド同梱の初期データは `src/data/pokemon.json`。
- 公開先: Vercel（https://unite-roulette.vercel.app）。`main` ブランチへの push で自動デプロイされる。

## 学びメモ

- 抽選ロジックを `lib/draw.ts` に純粋関数として切り出すことで、React コンポーネントに触れずにロジックだけ単発検証できる（`node --experimental-strip-types` でimportして試す運用がCLAUDE.mdに記載）。テストランナー未導入の現状でも「テストしやすい形」を先に用意しておく設計は参考になる。
- バックエンドを持たないアプリで「初期データの更新をユーザーに届ける」ために、保存データに `DATA_VERSION` を持たせてバージョン不一致なら破棄→再seedする、という素朴だが効果的なパターン。
- 抽選画面のタイマーを `intervalRef` / `timeoutsRef` に集約し、新規抽選やアンマウント時にまとめて解除することで、演出の多重実行を防いでいる。

## 図の更新方法

図のソースは `docs/architecture/*.mmd`(Mermaid)。編集したら以下で SVG を再生成する。

```bash
npx -y @mermaid-js/mermaid-cli -i docs/architecture/system.mmd -o docs/architecture/system.svg
npx -y @mermaid-js/mermaid-cli -i docs/architecture/dataflow.mmd -o docs/architecture/dataflow.svg
```
