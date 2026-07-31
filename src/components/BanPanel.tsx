import type { Pokemon } from "../data/types";
import type { BanSuggestion } from "../lib/draw";

type Props = {
  pokemon: Pokemon[];
  suggestions: BanSuggestion[];
  opponentBanIds: string[];
  appliedBanIds: string[];
  disabled: boolean;
  message: string | null;
  onOpponentChange: (ids: string[]) => void;
  onApply: () => void;
};

type BanInputProps = {
  label: string;
  pokemon: Pokemon[];
  ids: string[];
  selectedIds: ReadonlySet<string>;
  byId: ReadonlyMap<string, Pokemon>;
  disabled: boolean;
  onChange: (ids: string[]) => void;
};

function BanInput({
  label,
  pokemon,
  ids,
  selectedIds,
  byId,
  disabled,
  onChange,
}: BanInputProps) {
  function addBan(id: string) {
    if (!id || selectedIds.has(id)) return;
    onChange([...ids, id]);
  }

  return (
    <div className="ban-panel__side">
      <label className="ban-panel__side-label">
        {label}
        <select
          value=""
          disabled={disabled}
          onChange={(event) => addBan(event.target.value)}
        >
          <option value="">キャラを追加</option>
          {pokemon.map((p) => (
            <option key={p.id} value={p.id} disabled={selectedIds.has(p.id)}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="ban-panel__confirmed-list">
        {ids.length === 0 ? (
          <span className="ban-panel__empty">未入力</span>
        ) : (
          ids.map((id) => (
            <span key={id} className="ban-panel__confirmed-chip">
              {byId.get(id)?.name ?? id}
              <button
                type="button"
                aria-label={`${byId.get(id)?.name ?? id}を解除`}
                disabled={disabled}
                onClick={() => onChange(ids.filter((item) => item !== id))}
              >
                ×
              </button>
            </span>
          ))
        )}
      </div>
    </div>
  );
}

/** 味方のBAN投票候補と、試合開始後に判明した相手BANを扱う。 */
export function BanPanel({
  pokemon,
  suggestions,
  opponentBanIds,
  appliedBanIds,
  disabled,
  message,
  onOpponentChange,
  onApply,
}: Props) {
  const selectedIds = new Set(opponentBanIds);
  const byId = new Map(pokemon.map((p) => [p.id, p]));

  return (
    <section className="ban-panel">
      <div className="ban-panel__vote">
        <span className="field__label">BAN投票候補</span>
        <div className="ban-panel__suggestions">
          {suggestions.map((p, index) => (
            <span
              key={index}
              className={
                "ban-panel__suggestion" +
                (p ? "" : " ban-panel__suggestion--none")
              }
            >
              <small>BAN {index + 1}</small>
              {p?.name ?? "BANしない"}
            </span>
          ))}
        </div>
        <p className="ban-panel__hint">
          この結果を味方のBAN投票に使います。仮チームとは重複しません。
        </p>
      </div>

      <div className="ban-panel__inputs">
        <BanInput
          label="相手に確定されたBAN"
          pokemon={pokemon}
          ids={opponentBanIds}
          selectedIds={selectedIds}
          byId={byId}
          disabled={disabled}
          onChange={onOpponentChange}
        />
      </div>

      <button
        type="button"
        className="ban-panel__apply"
        disabled={disabled}
        onClick={onApply}
      >
        相手BANを反映
      </button>
      {appliedBanIds.length > 0 && (
        <p className="ban-panel__applied">
          相手BAN反映中: {appliedBanIds.map((id) => byId.get(id)?.name ?? id).join(" / ")}
        </p>
      )}
      {message && <p className="ban-panel__message">{message}</p>}
    </section>
  );
}
