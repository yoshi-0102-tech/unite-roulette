# ARCHITECTURE — unite-roulette

<!-- 勉強用の技術まとめ。「何を使っているか(事実)」と「なぜ選んだか(判断)」を分けて書く -->
<!-- 根拠がコード・STATUS.md・git log から確認できない推測には「(推測)」を付ける -->

- 一言でいうと: ポケモンユナイトのチーム編成（ポケモン＋技）をランダム抽選する、バックエンドを持たない静的Webアプリ
- 種別: Web アプリ（SPA）
- 更新日: 2026-07-16

## 技術スタック

| レイヤ | 技術 | 選定理由(なぜこれか) | 代替案と見送り理由 |
| --- | --- | --- | --- |
| 言語 | TypeScript | エディタ補完・型チェックで入力ミスを防ぐため（`data/types.ts` のコメントに明記）。 | JavaScript のみ（推測・見送り: 型のない自由記述はミス検知できないため不採用） |
| フレームワーク / 主要ライブラリ | React 19 + Vite 8 | 依存は React のみで、抽選・保存は標準API（`Math.random`, `localStorage`, `Blob`, `FileReader`）で自作し外部依存なし（CLAUDE.md に明記）。MVPを素早く作る用途に Vite の高速な dev server がマッチ（推測）。 | 状態管理ライブラリ（Redux/Zustand等）: 状態は `pokemon` 配列1つのみで `useState` + `props` で十分なため見送り（推測）。Next.js等のフレームワーク: SSR/ルーティング不要な単一画面アプリのため過剰（推測） |
| データ保存 | ブラウザ `localStorage`（キー `unite-roulette:pokemon` / `unite-roulette:players`）＋ 初期データ `src/data/pokemon.json` をビルド時に同梱 | バックエンドを持たずに「編集内容を保存し次回も使える」を実現するため。データの正はlocalStorageとし、`pokemon.ts` の `SEED_POKEMON` はあくまで初期値（CLAUDE.mdに明記）。保存データはバージョン管理（`DATA_VERSION`）し、seed 更新時に古い保存データを自動破棄することで、公開後もアプデ差分を訪問者に届けられる設計（`storage.ts` コメントに明記）。 | サーバー＋DB（Firebase等）: 個人利用のMVPには過剰でホスティング費用も発生するため見送り（推測）。IndexedDB: 保存量・構造ともシンプルなJSON配列で足りるため `localStorage` で十分と判断（推測） |
| 外部 API / サービス | なし（完全クライアント完結） | 抽選ロジックは純粋関数（`lib/draw.ts`）としてDOM/Reactからも外部APIからも独立させ、テストしやすさを優先（CLAUDE.mdに明記）。 | 該当なし |
| ビルド / 実行基盤 | Vite（`tsc -b && vite build`）→ Vercel（静的ホスティング、`main` push で自動デプロイ） | ビルド成果物が静的ファイルのみで、Vercelの無料枠・GitHub連携での自動デプロイと相性が良い（推測）。 | GitHub Pages / Cloudflare Pages: README のロードマップに検討先として記載があったが、実際は Vercel を採用（CLAUDE.mdに明記。選定理由の記録なし・推測） |
| Lint | oxlint | 高速なRust製リンターとして採用（推測、選定理由の記録は見当たらず） | ESLint: 標準的だが oxlint より低速なため見送りと推測（推測） |

## システム構成図

![システム構成図](docs/architecture/system.svg)

- **App.tsx**: `pokemon` 配列（アプリの唯一の状態）を一元管理し、変更のたびに `storage.ts` 経由で自動的に `localStorage` へ保存する。タブ切り替えで `Roulette` / `Editor` を出し分けるだけで、ルーティングライブラリは使っていない。
- **Roulette.tsx**: 抽選条件（人数・プレイヤー名・ロール指定）の入力と、`lib/draw.ts` の呼び出し、および抽選結果を1人ずつ確定させる演出（`setInterval`/`setTimeout`）を担当。
- **Editor.tsx**: ポケモン・技データの追加／編集／削除、JSONの書き出し・読み込み、初期データへのリセットを担当。
- **lib/draw.ts**: React・DOMに依存しない純粋関数 `drawTeam()`。ロール制約とチーム内重複排除、`linkedMoves`（技の組み合わせ固定）・`freeMoves`（試合中変更可）といったゲーム仕様を吸収する。
- **lib/storage.ts**: `localStorage` の読み書き、バージョン不一致・壊れたJSONに対するフォールバック（`sanitize()`）、JSONファイルの書き出し・読み込みを担当。

## データフロー

![データフロー](docs/architecture/dataflow.svg)

代表ユースケース「抽選する」の流れ:

1. 起動時に `App.tsx` が `loadPokemon()` を呼び、`localStorage` に妥当なデータがあればそれを、無ければ `SEED_POKEMON`（`pokemon.json` 由来）を初期状態にする。
2. 利用者が `Roulette.tsx` で人数・プレイヤー名・枠ごとのロール指定を入力し、「🎲 抽選する」を押す。
3. `drawTeam(pool, slots)`（純粋関数）が、枠ごとに「未使用」かつ「ロール条件に合う」候補へ絞り込み、`pickRandom` でポケモンを決定。続けて `linkedMoves`／`freeMoves`／通常のいずれかのルールで技を決定する。候補が0件の枠があれば `ok:false` でエラー理由を返す。
4. 成功時は結果を `results` state に反映し、`intervalRef`/`timeoutsRef` で管理するタイマーで1人ずつパラパラ演出しながら確定表示する。

## 実行環境・起動方法

- 起動方法:
  ```bash
  npm install
  npm run dev     # http://localhost:5173
  npm run build   # tsc -b && vite build（dist/ を生成）
  npx tsc -b      # 型チェックのみ
  ```
- 必要な環境変数・認証情報: なし（外部APIを一切使わないため）
- データの保存先: 利用者ブラウザの `localStorage`（キー: `unite-roulette:pokemon`, `unite-roulette:players`）。ビルド同梱の初期データは `src/data/pokemon.json`。
- 公開先: Vercel（https://unite-roulette.vercel.app）。`main` ブランチへの push で自動デプロイされる。

## 学びメモ

- 抽選ロジックを `lib/draw.ts` に純粋関数として切り出すことで、React コンポーネントに触れずにロジックだけ単発検証できる（`node --experimental-strip-types` でimportして試す運用がCLAUDE.mdに記載）。テストランナー未導入の現状でも「テストしやすい形」を先に用意しておく設計は参考になる。
- バックエンドを持たないアプリで「初期データの更新をユーザーに届ける」ために、保存データに `DATA_VERSION` を持たせてバージョン不一致なら破棄→再seedする、という素朴だが効果的なパターン。

## 図の更新方法

図のソースは `docs/architecture/*.mmd`(Mermaid)。編集したら以下で SVG を再生成する。

```bash
npx -y @mermaid-js/mermaid-cli -i docs/architecture/system.mmd -o docs/architecture/system.svg
npx -y @mermaid-js/mermaid-cli -i docs/architecture/dataflow.mmd -o docs/architecture/dataflow.svg
```
