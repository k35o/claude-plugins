# ブラウザから呼ぶAPI（SPA、HonoなどのAPIサーバー）

## ハードルール（違反は必ず指摘）

### セッションとCookie

- セッションの Cookie には `HttpOnly`・`Secure`・`SameSite=Lax`（か `Strict`）を付ける。サブドメインと共有しないなら `__Host-` を付けて `Domain` を書かない
- ログインと権限の変更でセッション ID を作り直し、ログアウトではサーバー側のセッションも消す
- SPA のルートガードは見た目の制御にすぎない。守るデータは API 側で認可する。公開したバンドルに入れた画面や定数は誰でも読める

### CSRF

Cookie で認証するエンドポイントに当てはめる。`Authorization` ヘッダーだけで認証する API には要らない。

- 状態を変える処理を GET に置かない。`SameSite=Lax` の Cookie は、別サイトからのリンクでの GET に付く
- 状態を変えるリクエストは `Sec-Fetch-Site` が `same-origin` のものだけ通す。ヘッダーがなければ `Origin` を許可リストと比べ、どちらも確かめられなければ拒否する。`same-site` は、すべてのサブドメインを信用できるときだけ通す
- `SameSite` だけに頼らない。サブドメインは同じサイトとして扱われる
- JSON の API では、`Content-Type` が `application/json` でないリクエストを拒否する。フォームは `text/plain` で JSON の形の本文を送れる
- フレームワークのミドルウェアは、何を検査しないかまで確かめる。Hono の `csrf()` が見るのはフォームで送れる `Content-Type` だけで、JSON のリクエストは通す。JSON を守るのは CORS のプリフライトなので、CORS を緩めると一緒に崩れる

### CORS

- リクエストの `Origin` をそのまま `Access-Control-Allow-Origin` に返しながら `Access-Control-Allow-Credentials: true` を付けるのは HIGH。許可するオリジンは完全一致の一覧で持つ
- `endsWith('example.com')` や、`.` をエスケープしていない正規表現で比べない（`evilexample.com` が通る）。プレビュー環境のために `*.vercel.app` や `*.pages.dev` を丸ごと許可しない（誰でも作れる）
- `null` を許可しない
- CORS は読み取りの制限で、認可ではない。ブラウザ以外からは届く

## ソフトガイドライン（人間レビューに回す）

- HTML を返すサーバーや CDN に、CSP（`frame-ancestors` を含む）、`X-Content-Type-Options: nosniff`、HSTS がない
