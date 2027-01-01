# Next.js（App Router / RSC / Server Functions）

## 高優先で見るべき場所

- `'use server'` を含むファイルと、`'use server'` を書いたインライン関数：Server Functions のエントリ。export したものはすべて直接 POST で呼べる
- `app/**/route.ts`：Route Handlers
- `proxy.ts`（Next.js 15 までの `middleware.ts`）：全リクエストに乗るが、楽観的なチェック専用
- `'use cache'` を使う関数：別のユーザーにキャッシュが漏れる
- `next.config.*`：`images.remotePatterns`・`images.dangerouslyAllowLocalIP`・`images.dangerouslyAllowSVG`・`serverActions.allowedOrigins`・`distDir`・`headers()`・`rewrites()`

## ハードルール（違反は必ず指摘）

### 認可

- Server Functions と Route Handlers は、それぞれの関数の中でセッションを取得して認可する。action の ID は秘密ではない
- 認可が `proxy.ts` や layout にしかないのは HIGH。Next.js は proxy を認可の境界とみなさず、2026年12月からは迂回を脆弱性として扱わない（advisory が出ないまま普通のバグとして直る）。layout はクライアント側の遷移で再実行されない

### Server Functions

- 戻り値はクライアントにシリアライズされる。Client Components に渡す props も同じなので、必要なフィールドだけの DTO にする
- ソースがクライアントに漏れた脆弱性があるので、関数の中にも秘密を直接書かない
- `redirect()` の行き先に利用者の入力を使うときは、オリジンを検証する。アプリ内のルートに飛ばす場合も、そのルートが外部へリダイレクトしないかを見る

### Route Handlers

- 組み込みの `Origin` の検査は Server Functions のもので、Route Handlers には効かない。Cookie で認証する Route Handlers は [browser-api.md](browser-api.md) の CSRF の節も当てはめる
- 外部から `fetch` した `Response` をそのまま返さない。本文と、必要なヘッダーだけで組み立て直す

### キャッシュ

- `'use cache'` の関数でユーザーごとのデータを扱うときは、サーバー側で解決したユーザー ID を引数で渡し、キャッシュのキーに含める。クライアントから受け取った `userId` を引数に取るキャッシュ関数を export しない
- キャッシュ関数の引数や `cacheTag` に秘密や PII を入れない（キャッシュのキーとして保存される）

### 版

- `next`・`react`・`react-server-dom-*` は、サポート中のメジャーの最新のセキュリティリリースに上げる。RSC と `use cache` では認証なしの RCE が出ている。最新の版は nextjs.org/blog のセキュリティリリースで確かめる
