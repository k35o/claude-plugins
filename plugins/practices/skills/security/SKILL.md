---
name: security
description: 変更やPRをレビューするときに使う。`/code-review`や`/security-review`を含むレビューでは必ず読み、ハードルールに反する箇所を指摘する。「レビューして」「このPR大丈夫？」「セキュリティを見て」と言われたときや、APIのエンドポイント、Server Functions、認証とセッション、Cookie、CORS、リダイレクト、ファイルのアップロード、キャッシュ、依存、GitHub Actionsに触れるコードを書くときにも使う。
---

# Security

Webアプリのセキュリティに関わる変更を書く、レビューするときに参照する脅威モデル。

このファイルのルールは構成を問わず当てはめる。加えて、変更が当てはまる構成の参照を読む。両方に当てはまれば両方読む。

- Next.js（App Router、Server Functions、Route Handlers、`use cache`）を使うとき：[references/nextjs.md](references/nextjs.md)
- ブラウザから自前のAPIを呼ぶとき（SPAと別立てのAPI、HonoなどのAPIサーバー、Cookieのセッション）：[references/browser-api.md](references/browser-api.md)

## 高優先で見るべき場所

- 外から直接呼べる入口：APIのルート、Server Functions、Webhookの受け口、認証のコールバック
- セッションとCookie、CORS、CSRFの設定
- 利用者から受け取ったURLへの`fetch`とリダイレクト
- ユーザーごとのデータを入れるキャッシュ（CDN、`Cache-Control`、フレームワークのキャッシュ）
- `.github/workflows/**`：リポジトリ全体の CI 権限に効く
- `package.json`・`pnpm-workspace.yaml`・lockfile：サプライチェーンの入口

---

## ハードルール（違反は必ず指摘）

### シークレットと設定

- `.env*` を含む変更は指摘する（コミット禁止）。値の入っていない見本（`.env.example`）は除く
- ビルドでクライアントに埋め込まれる環境変数（`NEXT_PUBLIC_*`、`VITE_*`、`PUBLIC_*`）に、秘密値・API キー・PII を絶対に置かない
- トークン比較は `crypto.timingSafeEqual` などの定数時間比較。`===` は不可
- ハードコードされた API キー（`sk_live_`、`AKIA`、Slack `xoxb-` など）禁止
- クライアントに返す値は、DB の行をそのまま渡さず、必要なフィールドだけの DTO にする

### 入力検証

- 外から呼べる入口では、業務ロジックより前に zod 等のスキーマ検証を通す（引数はクライアントが自由に組み立てられる）
- 更新系で、受け取ったオブジェクトをそのまま DB に渡さない。`role` や `userId` のような、利用者に変えさせない列まで書き換えられる
- ユーザー入力をファイルパスに使うとき、`path.relative` でディレクトリエスケープ（`..`）が
  ないか確認
- SQL は必ずパラメタライズドクエリ／プリペアドステートメント／ORM 経由。文字列連結禁止
- shell コマンド：`child_process.exec`/`execSync` でユーザー入力を渡さない。`execFile`/
  `spawn` に引数配列で渡す形にする
- アップロードは、サイズの上限と種類の許可リストをサーバーで確かめ、保存名はサーバーで作る。アプリと同じオリジンから HTML や SVG として表示させない

### 認可

- 外から呼べる関数は、それぞれの中（か、そこから必ず通るデータ層）でセッションを取得して認可する。画面を出さないことや、手前のミドルウェアだけに任せない
- リソース所有チェック（IDOR 防止）：ID から引いたレコードが「ログインユーザーのものか」
  を都度確認する
- 管理者専用のパスは `requireRole("admin")` 等のチェックを必ず通す
- 認可や署名の検証が例外やタイムアウトになったら拒否する。`catch` で続行する、検証用の秘密が未設定なら検証を飛ばす、といった通し方は HIGH

### 外部へのリクエストとリダイレクト

- 利用者が決めた URL にサーバーから `fetch` するときは、接続先のホストを許可リストで絞る（SSRF）。任意の URL を受ける機能なら、名前解決した後の IP でプライベート、ループバック、リンクローカル（`169.254.169.254` など）を拒否し、リダイレクトは自動で追わずに飛び先ごとに同じ検証をする。URL の文字列だけを調べる検証は、DNS とリダイレクトで抜けられる
- `returnTo` や `next` のような戻り先は、`new URL(value, origin)` で解決して、オリジンが自分と一致するものだけに飛ばす（オープンリダイレクト）。`startsWith('/')` だけでは `//evil.example` や `/\evil.example` が通る
- Webhook は、パース前の生の本文で署名を検証してから処理する

### キャッシュ

- ユーザーごとのレスポンスを共有のキャッシュに載せない。`Cache-Control: private` か `no-store` を付ける。サーバー側のキャッシュでは、サーバーで解決したユーザー ID やテナント ID をキーに含める

### 依存とサプライチェーン

- フレームワークとランタイムが、使っているメジャーの最新のセキュリティリリースより古いのは HIGH。サポートの終わったメジャーには修正が出ない。どの版が最新かは記憶で判断せず、公式のリリースか advisory で確かめる
- pnpm の `allowBuilds` への追加、`dangerouslyAllowAllBuilds`、`minimumReleaseAge` を下げる変更、`blockExoticSubdeps`・`trustPolicy` を外す変更は指摘する（インストール時のスクリプトで広がるワームが続いている）
- git リポジトリや tarball の URL を指す依存の追加は指摘する

### DOM / React

- `dangerouslySetInnerHTML` は禁止。例外は DOMPurify などで明示的に sanitize した HTML のみ
- `.innerHTML =`、`document.write` 禁止
- `<a href={...}>` にユーザー入力 URL を渡す場合は、`https:` などの許可したスキームだけを通す（`javascript:` を弾く）
- `eval`、`new Function(...)` 禁止

### 暗号

- 自前暗号は書かない。`crypto.subtle`、`node:crypto` を使う
- セキュリティ目的の乱数は `crypto.randomUUID()` / `crypto.getRandomValues()`。
  `Math.random()` は不可
- 認証トークンの localStorage 保存禁止（XSS で抜かれる）。httpOnly Cookie を使う

### ログとエラー

- 以下を INFO 以上で出さない：パスワード、トークン、JWT、フルクレカ番号、認証エンドポイント
  のリクエストボディ全体、メールアドレス（PII 扱い）
- 例外のメッセージ、スタック、SQL をレスポンスに載せない

### GitHub Actions

- workflow の先頭で `permissions: {}` か `contents: read` を明示し、必要な権限は job ごとに足す（既定の権限はリポジトリの設定次第なので、書いていなければ指摘）。`id-token: write` は publish の job だけに付ける
- `pull_request_target`・`workflow_run`・`issue_comment` で PR のコードを checkout・実行しない。`actions/checkout` の `allow-unsafe-pr-checkout` や、`run:` の中の `git`・`gh` で PR のコードを取ってくるのも同じ
- `${{ github.event.* }}`・`${{ github.head_ref }}` などを `run:` に直接埋め込まない。`env:` で渡す（コマンドインジェクション）
- publish・release の job（`id-token: write`・`contents: write` を持つ）で、PR から書き込めるキャッシュを restore しない（`setup-node` の pnpm キャッシュを含む）。publish は `push`・`release`・`workflow_dispatch` からだけ行う。キャッシュへの書き込みは `permissions:` では止まらない
- サードパーティの action はタグではなくコミット SHA で固定する

---

## ソフトガイドライン（人間レビューに回す）

- 500 行を超えるファイルはセキュリティ問題が紛れやすい。リファクタ提案を添える
- 認証・入力処理での `@ts-expect-error` / `@ts-ignore` はバイパスの匂い。理由がないなら指摘
- セキュリティ関連のパスで `try { ... } catch { /* 黙殺 */ }` パターン
- ログイン、パスワードの再設定、メールの送信、費用のかかる処理に、回数の制限がない
- 依存追加：ランタイム依存を増やす変更は justification を求める。standard library で済む
  ものを優先
