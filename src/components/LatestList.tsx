import { LATEST_POKEMON_NAMES } from "../data/latest";
import type { Pokemon } from "../data/types";

type Props = {
  pokemon: Pokemon[];
};

/** 最新実装キャラのリストと、データへの収録状況を照合表示する。 */
export function LatestList({ pokemon }: Props) {
  const names = new Set(pokemon.map((p) => p.name));
  const missingCount = LATEST_POKEMON_NAMES.filter((n) => !names.has(n)).length;
  const collectedCount = LATEST_POKEMON_NAMES.length - missingCount;

  return (
    <section className="latest panel">
      <span className="field__label">
        📡 最新実装キャラ（新しい順・収録 {collectedCount}/
        {LATEST_POKEMON_NAMES.length}）
      </span>
      <div className="latest__chips">
        {LATEST_POKEMON_NAMES.map((name) => {
          const collected = names.has(name);
          return (
            <span
              key={name}
              className={
                "latest__chip" +
                (collected ? "" : " latest__chip--missing")
              }
            >
              {collected ? "✓" : "！"} {name}
            </span>
          );
        })}
      </div>
      {missingCount > 0 && (
        <p className="latest__hint">
          「！」は未収録キャラです。編集画面から追加してください。
        </p>
      )}
    </section>
  );
}
