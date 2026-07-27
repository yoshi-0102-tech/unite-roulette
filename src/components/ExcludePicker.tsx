import { useState } from "react";
import { ROLES, type Pokemon } from "../data/types";

type Props = {
  pokemon: Pokemon[];
  excludedIds: string[];
  onChange: (ids: string[]) => void;
};

/** 「今回使わないキャラ」をチェックで除外するピッカー（未所持対策）。 */
export function ExcludePicker({ pokemon, excludedIds, onChange }: Props) {
  const [search, setSearch] = useState("");
  const excludedSet = new Set(excludedIds);

  function toggle(id: string) {
    const next = new Set(excludedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  }

  function clearAll() {
    onChange([]);
  }

  return (
    <details className="exclude">
      <summary className="exclude__summary">
        🚫 使わないキャラを除外（除外中: {excludedIds.length}体）
      </summary>
      <div className="exclude__body">
        <div className="exclude__toolbar">
          <input
            className="exclude__search"
            placeholder="キャラ名で検索"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            type="button"
            className="exclude__clear"
            onClick={clearAll}
            disabled={excludedIds.length === 0}
          >
            すべて解除
          </button>
        </div>
        {ROLES.map((role) => {
          const items = pokemon.filter(
            (p) => p.role === role && p.name.includes(search),
          );
          if (items.length === 0) return null;
          return (
            <div key={role} className="exclude__group">
              <h3 className="exclude__group-title">
                {role}（{items.length}）
              </h3>
              <div className="exclude__list">
                {items.map((p) => (
                  <label key={p.id} className="exclude__item">
                    <input
                      type="checkbox"
                      checked={excludedSet.has(p.id)}
                      onChange={() => toggle(p.id)}
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
