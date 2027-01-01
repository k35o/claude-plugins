# claude-plugins

k8o 個人用の Claude Code プラグイン marketplace。

| プラグイン | 内容 |
| --- | --- |
| `mcp` | グローバルに使う MCP サーバを宣言的に管理する |
| `hud` | プロンプト上の帯に、使用上限と日付・時刻・天気、dotfiles の更新ボタンを出す |
| `theme` | アプリの色と会話の裏の背景を、k8o.me のダークの見た目にする |
| `guard` | 危険なシェルコマンド、mise で管理していない言語の実行、他のリポジトリへの被リンクになる参照、パッケージマネージャの取り違え、main への直接の push、Conventional Commits でないコミットを実行前に拒否し、設定ファイルへの書き込みを人に確認する |
| `practices` | コードを書く、レビューするときの k8o の判断基準を、スキルとして配る |

## 使い方

任意のマシンで:

```sh
claude plugin marketplace add k35o/claude-plugins
claude plugin install mcp@k8o -s user
claude plugin install hud@k8o -s user
claude plugin install theme@k8o -s user
claude plugin install guard@k8o -s user
claude plugin install practices@k8o -s user
```

以後 MCP の増減は [`plugins/mcp/.mcp.json`](plugins/mcp/.mcp.json) を編集して push するだけ。各マシンでは:

```sh
claude plugin marketplace update k8o
```

で反映（Claude の再起動が必要）。

## secrets

秘密は `.mcp.json` に書かず、コマンドを `fnox exec --` でラップして起動時に注入する（機密は `-P bot`）。このリポジトリには秘密を含めないので public で運用できる。

```jsonc
{
  "some-api": { "command": "fnox", "args": ["exec", "--", "some-mcp-server"] }
}
```

## hud

プロンプト上の帯の左に 5時間・7日の使用率とリセット時刻を、右に dotfiles の更新ボタンと日付・時刻・天気（今日の最高・最低気温と降水確率つき）を出す。

- 使用率はサブスクリプションで使っているときだけ出る。開いているセッションのどれかが取った一番新しい値を出し、1 分より古くなったら取り直す。
- 天気は [Open-Meteo](https://open-meteo.com/) から 30 分ごとに取る。API キーは要らない。
- 場所は東京駅の緯度経度が既定。設定メニューの `hud` の緯度・経度で変える。
- dotfiles の `dotfiles-check.sh` が `${XDG_CACHE_HOME:-$HOME/.cache}/dotfiles-notify/count` に 1 以上のコミット数を書いているあいだ、「dotfiles を更新」ボタンを出す。件数は毎分読み直す。押すとその場で dotfiles の `ds` をホームディレクトリで走らせ、終わるまでボタンの代わりに「dotfiles を更新中…」と出す。結果は会話に 1 行で出し、失敗したら出力の末尾 20 行も付ける。更新中にセッションを閉じると、`ds` も途中で止まる。

## theme

デスクトップアプリとモバイルアプリを、[k8o.me](https://k8o.me) のダークの見た目にする。

- 色は k8o.me のデザインシステムに合わせる。面はほぼ黒の灰色、文字は白に近い灰色、アクセントはティールにする。
- 会話の裏に、k8o.me のダークの背景を写した絵を描く。ほぼ黒の下地に、上からのティールの淡い光と、右上と右下の隅から流れるクラゲの足の線を重ねる。
- k8o.me では足を左上と右下から流すが、アプリの左上はサイドバーに隠れるので、上の足は左右を反転して右上に置く。
- 有効にしたセッションは、アプリの設定がライトでもダークで表示する。ライトの色は持たない。
- 足の細い線はぼかすと消えるので、背景の上のパネルはぼかさず、不透明度 0.4 のすりガラスにする。
- ターミナルとエディタはテーマを描かないので、何も変わらない。
- テーマはセッションに 1 つなので、ほかのプラグインもテーマを指定すると、後から指定したほうだけが残る。
- `hooks/make-colors.js` は Claude Code が配る色の生成器の写しで、手を入れない。Claude Code を更新したら、plugin-authoring スキルのフォルダから写し直す。

## guard

ツールの呼び出しを実行前に調べ、決まりに当たるものを理由つきで拒否するか、人に確認する。

Bash のコマンドが次のどれかに当たると拒否する。

- `curl … | bash` のように、取得したスクリプトをそのままシェルやインタプリタに渡す
- `chmod 777` や `666`、`o+w` で、誰でも書き込める権限にする
- キーチェーンや `fnox` から秘密の値を出力に読み出す
- `python` や `ruby`、`perl` のような言語のコマンドを、mise で管理していないのに実行する
- `git commit` や、`gh` で PR・Issue・リリースに書き込むコマンド（`gh api` を含む）に渡す文面に、他のリポジトリの Issue や PR への参照（`owner/repo#123` や URL）を含める
- lockfile や `package.json` の `packageManager` と違うパッケージマネージャで、install、add、remove、update、run、exec、test を実行する
- main や既定ブランチに直接 `git push` する
- `git commit` に渡すメッセージの 1 行目が Conventional Commits の形でない

次の場所への書き込みは、拒否せずに人に確認する。auto モードでも分類器には任せず、許可を求める窓を出す。

- シェル起動ファイル（`~/.zshrc`、`~/.zshenv`、`~/.config/zsh/` など）と `~/.gitconfig`、`~/.ssh`
- Claude Code の設定（`.claude/settings*.json`）とフック、プラグイン

書き込みは、Bash のリダイレクトと `tee`、Edit と Write で見る。`cp` や `sed -i` での書き込みは見ない。

言語のコマンドは `python`、`pip`、`ruby`、`gem`、`perl` を見て、`mise which` が失敗するものを拒否する。その場所の mise の設定で有効になっていれば通すので、要る言語は mise に足す。`./gen.py` のように直接実行したスクリプトの言語は見ない。

他のリポジトリへの参照は、GitHub が相手のリポジトリに被リンクを残すので拒否する。バッククォートで囲んだ参照はリンクにならないので通す。`--body-file` や `-F <file>` で渡したファイルの中身は見ない。

パッケージマネージャは、コマンドを実行する場所（セッションの作業ディレクトリと、コマンドの中の `cd`）から親をたどり、最初に見つけた `package.json` の `packageManager` か lockfile（`pnpm-lock.yaml`、`yarn.lock`、`package-lock.json`、`bun.lock`、`bun.lockb`）で決める。`.git` のある場所より上はたどらない。どちらもなければ、どのパッケージマネージャでも通す。拒否するときは、そのプロジェクトのパッケージマネージャで書いたコマンドを示す。`bun run gen.ts` のようにファイルを bun で動かすだけのコマンドと、`pnpm build` のようにサブコマンドを省いたスクリプトの実行は見ない。

push は、送り先が main か既定ブランチ（`origin/HEAD` の指す先）なら拒否し、`feature/`・`fix/`・`chore/` のブランチから PR を出すよう案内する。`--all` と `--mirror` は main も送るので拒否する。ブランチを書かない `git push` と `HEAD` への push は今いるブランチか、同じコマンドの中で前に `git switch` や `git checkout` で切り替えたブランチで、`cd` や `git -C` で移った先はそのリポジトリで判定する。タグだけの push は通す。

コミットメッセージは、`-m` と `--message`、ヒアドキュメントで渡す `-F -` の 1 行目を見る。type は feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert のどれかにする。`-F <file>` やエディタで書くメッセージと、`"$MESSAGE"` のように実行するまで中身がわからないメッセージは見ない。

`/` や `~` の再帰削除は、Claude Code 自身が危険な操作として見ているので、guard では見ない。

コマンドは、引用符、改行、`&&` やパイプ、ヒアドキュメント、コマンド置換で区切ってから、実際に動くものだけを見る。`timeout` や `sudo`、`env`、`xargs` などの前置きは外し、`bash -c` や `eval`、`find -exec` に渡したコマンドは中まで見る。引用符やヒアドキュメントの中にあるだけの文字列は見ない。変数に入れたコマンド、ファイルに書いたスクリプトの中身、`ssh` や `docker run`、`mise exec`、`fnox exec` に渡したコマンドは見ない（`fnox exec` は `env` と `printenv` だけを見る）ので、すり抜ける書き方はある。権限の `deny` と `ask` は別に設定しておく。guard が調べている途中で止まったときは、その操作を通さずに人に確認する。

## practices

コードを書く、レビューするときの判断基準をスキルにしたもの。スキル名は `practices:<スキル名>` になる。

| スキル | 使う場面 |
| --- | --- |
| `practices:react` | React のコンポーネントやフックを書く、直す、レビューする |
| `practices:testing` | テストを書く、設計する、レビューする |
| `practices:api` | HTTP の API を設計する、エンドポイントを足す、外部の API を呼ぶ |
| `practices:typescript` | TypeScript の型を設計する、書く、レビューする |
| `practices:security` | 変更をレビューする（`/code-review` と `/security-review` を含む）。ハードルールに反する箇所を必ず指摘する |

- スキルは Read、Grep、Glob、Skill しか使えない読み取り専用の環境でも読む。参照はスキルのディレクトリ内の相対パスで書き、`~/.claude` のような利用者の環境を前提にしない。

## 注意

- `fnox` を使う stdio サーバは、`fnox` バイナリと鍵がある自分の端末でのみ点灯する（クラウド/リモート実行環境では動かない）。どこでも使いたいものは http/リモート MCP を優先する。
