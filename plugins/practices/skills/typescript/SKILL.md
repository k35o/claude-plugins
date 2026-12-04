---
name: typescript
description: TypeScriptの型を設計する、書く、レビューするときに使う。props、state、APIレスポンス、フォーム入力に型をつけるとき、`any`や`as`、`!`を消したいとき、型エラーを直すときや、「型をつけて」「この型どう？」「asを外して」「型エラー直して」と言われたときにも使う。
---

# TypeScript

型の仕事は、間違った値をコンパイル時に弾くこと。型エラーを`as`や`any`で黙らせても、エラーは実行時に移るだけで消えない。不正な状態を書けない型にして、コンパイラに確かめさせる。

## 書かないもの

- `any`。外から来た値は`unknown`で受ける
- 検証していない値への`as`、`as unknown as T`、非nullアサーションの`!`
- `@ts-ignore`と`@ts-expect-error`で型エラーを黙らせる。型のテストで「エラーになること」を確かめる`@ts-expect-error`は除く
- `enum`。文字列リテラルのunionにする（`enum`は実行時のコードを生み、`erasableSyntaxOnly`やNode.jsの型ストリップでは書けない）
- 真偽値と省略可能なフィールドの組み合わせで状態を表す
- unionの`switch`で、何もしないか既定値を返す`default`
- 引数か戻り値の1か所にしか出てこない型引数。`<T>(x: T) => void`は`(x: unknown) => void`でいい

レビューでは、これらに当たる箇所を指摘し、下の節の直し方を添える。

## 状態は判別共用体で表す

```ts
// ❌ 「アップロード中なのにURLがある」状態を書けてしまい、使う側が`url!`と書く
type Upload = {
  isUploading: boolean;
  progress?: number;
  url?: string;
  error?: string;
};

// ✅ ありうる状態だけを書ける
type Upload =
  | { kind: 'idle' }
  | { kind: 'uploading'; progress: number }
  | { kind: 'done'; url: string }
  | { kind: 'failed'; error: string };
```

判別子の名前はプロジェクトの既存のものに合わせ、なければ`kind`にする。`type`はReactのpropsでHTMLの`type`属性とぶつかる。

## 網羅チェック

unionを分岐するときは、`default`で`never`に代入してから投げる。変種を足すと、対応していない分岐がコンパイルエラーになる。値を返す`switch`でも返さない`switch`でも、この形にそろえる。

```ts
default: {
  const unexpected: never = upload;
  throw new Error(`未対応のkind: ${JSON.stringify(unexpected)}`);
}
```

値を対応づけるだけなら、`switch`ではなく`satisfies Record<Union, T>`の表にする。キーが欠けるとエラーになる。

```ts
const uploadLabel = {
  idle: '未選択',
  uploading: 'アップロード中',
  done: '完了',
  failed: '失敗',
} satisfies Record<Upload['kind'], string>;
```

## 不正な値を作れない形にする

緩い型を実行時のチェックで制限するのではなく、正しい値しか組み立てられない形を選ぶ。

- 空でない配列は`[T, ...T[]]`
- 終わりが始まりより前にならない期間は、`start`と`end`ではなく`start`と`durationMs`

型を強めるのは、緩い型のせいで使う側が嘘をつくときだけにする。`!`、`xs[0] as T`、「起きないはず」の`throw`が目印。どの操作も空のまま成り立つなら`T[]`のままでいい（空配列の合計は0）。

```ts
type NonEmpty<T> = [T, ...T[]];

// ❌ 空配列を渡せるのに、空でないふりをしている
function latest(versions: Version[]): Version {
  return versions[0]!;
}

// ✅ 引数を強めると`!`が消える
function latest(versions: NonEmpty<Version>): Version {
  return versions[0];
}
```

呼び出し側が空でないと保証できないなら、戻り値を`Version | undefined`に弱める。`T[]`から`NonEmpty<T>`への絞り込みは、境界で1回だけ`(xs: T[]): xs is NonEmpty<T> => xs.length > 0`の型ガードで行う。

## ブランド型

同じプリミティブ型で意味が違う値（エンティティごとのID、単位の違う数値）を取り違えるとバグになり、その値がモジュールをまたいで運ばれるときに使う。手当たり次第にはつけない。引数を並べたときの取り違えだけなら、先に引数をオブジェクトにする（「引数」の節）。

```ts
type UserId = string & { readonly __brand: 'UserId' };
type OrderId = string & { readonly __brand: 'OrderId' };

function isUserId(value: string): value is UserId {
  return /^usr_[0-9a-z]+$/.test(value);
}
```

ブランドをつけるのは境界のパース関数だけにする。値を確かめる型ガードを通してつけ、呼び出し側で`as UserId`と書かない。

## 境界でパースし、内側では型を信じる

外から来る値は、境界で1回だけパースしてドメインの型にする。フロントエンドの境界は、`fetch`のレスポンス、`JSON.parse`、`localStorage`、URLのパラメータ、`FormData`、`postMessage`、環境変数、Server Functionの引数。

```ts
type Order = { id: OrderId; userId: UserId; total: number };

function parseOrder(data: unknown): Order {
  if (typeof data !== 'object' || data === null) throw new Error('注文がオブジェクトではない');
  if (!('id' in data) || typeof data.id !== 'string' || !isOrderId(data.id)) throw new Error('注文IDが不正');
  if (!('userId' in data) || typeof data.userId !== 'string' || !isUserId(data.userId)) throw new Error('ユーザーIDが不正');
  if (!('total' in data) || typeof data.total !== 'number') throw new Error('合計が不正');
  return { id: data.id, userId: data.userId, total: data.total };
}

const body: unknown = await res.json();
if (!Array.isArray(body)) throw new Error('注文の一覧が配列ではない');
const orders = body.map(parseOrder);
```

- パース関数は`unknown`を受け取り、ドメインの型を返す。中の書き方はプロジェクトの既存のやり方に合わせる。
- `FormData`、`URLSearchParams`、`Record<string, unknown>`、APIの生のレスポンスの型を、境界の内側に持ち込まない。
- 内側では型を信じる。型が「ある」と言っている値に`?.`や`?? ''`、再検証を足さない。足したくなるなら、型か境界のパースのほうが間違っている。

## `as`を使わない

- オブジェクトの形を確かめたいときは`satisfies`を使う。`as`は足りないプロパティを見逃し、型を宣言した型に広げる。`satisfies`は足りなければエラーにし、`'dark'`のようなリテラル型も残す。
- `as const`はキャストではないので使ってよい。`as const satisfies T`で、リテラル型を残したまま形を確かめられる。
- 絞り込みは、判別子 > `in` > `typeof`・`instanceof` > 自作の型ガード の順に選ぶ。`as`は検証の後だけ。
- 型ガード（`value is T`）の中身はコンパイラが確かめない。主張したプロパティをすべて確かめる。嘘をつく型ガードは、安全そうな名前の裏にバグを隠すので`as`より悪い。

既存の`as`を外すときは、推論できない理由を探して直す。

- 判別子がない → 足して判別共用体にする
- 元の型が広すぎる（`Record<string, unknown>`など）→ 境界でパースして狭める
- 型で表せない → ブランド型か`satisfies`

## 既存の型から導く

新しい型を書く前に、`Pick`・`Omit`・`ReturnType`・`Awaited`・`typeof`・`Order['id']`で既存の型から導けないかを見る。コンポーネントのpropsは`ComponentProps<typeof Button>`、選択肢の一覧は`as const`の配列から`(typeof STATUSES)[number]`で導く。APIクライアントやDBの型が生成されているなら、手で写さずそこから導く。

導くのは同じものを指す型だけにする。形がたまたま同じなだけの型を導くと、片方の都合による変更がもう片方を壊す。

## 引数

同じ型の引数が2つ以上並ぶなら、オブジェクトで受ける。順番を入れ替えてもコンパイルが通ってしまうのを防ぐ。毎フレームの描画やパーサーのように、オブジェクトを作るコストが効く熱いループでは位置引数のままでいい。

## Gotcha

- `JSON.parse`と`Response.json()`の戻り値は`any`なので、そのまま使うと型検査が黙って外れる。`const body: unknown = await res.json()`のように`unknown`で受けてからパースする。
- `catch (e)`の`e`は`unknown`。`(e as Error).message`ではなく`e instanceof Error`で絞り込む。
- Reactのコンポーネントで、一部の変種にしかないpropを引数の分割代入で取り出すとエラーになる。`props`のまま判別子で絞り込み、分岐の中で取り出す。
- TypeScript 5.5から、`xs.filter((x) => x !== undefined)`のような単純な関数は型述語が推論される。`(x): x is T =>`を手で書かない。
- `Object.keys`の戻り値は`string[]`。オブジェクトは型にないキーも持てるので、`as (keyof T)[]`で直さない。キーの一覧が要るなら、キーの`as const`配列を先に作り、オブジェクトの型をそこから導く。
