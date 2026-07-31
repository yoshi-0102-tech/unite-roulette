import type { Pokemon } from "../data/types";

type Props = {
  pokemon: Pokemon[];
  suggestions: Pokemon[];
  allyBanIds: string[];
  opponentBanIds: string[];
  appliedBanIds: string[];
  disabled: boolean;
  message: string | null;
  onAllyChange: (ids: string[]) => void;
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

/** BAN投票候補と、試合開始後に判明した確定BANを扱う。 */
export function BanPanel({
  pokemon,
  suggestions,
  allyBanIds,
  opponentBanIds,
  appliedBanIds,
  disabled,
  message,
  onAllyChange,
  onOpponentChange,
  onApply,
}: Props) {
  const selectedIds = new Set([...allyBanIds, ...opponentBanIds]);
  const byId = new Map(pokemon.map((p) => [p.id, p]));

  return (
    <section className="ban-panel">
      <div className="ban-panel__vote">
        <span className="field__label">BAN投票候補</span>
        <div className="ban-panel__suggestions">
          {suggestions.map((p) => (
            <span key={p.id} className="ban-panel__suggestion">
              {p.name}
            </span>
          ))}
        </div>
        <p className="ban-panel__hint">
          投票候補は仮チームと重複しません。実際に確定したBANを下で入力してください。
        </p>
      </div>

      <div className="ban-panel__inputs">
        <BanInput
          label="味方の確定BAN"
          pokemon={pokemon}
          ids={allyBanIds}
          selectedIds={selectedIds}
          byId={byId}
          disabled={disabled}
          onChange={onAllyChange}
        />
        <BanInput
          label="相手の確定BAN"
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
        確定BANを反映
      </button>
      {appliedBanIds.length > 0 && (
        <p className="ban-panel__applied">
          反映中: {appliedBanIds.map((id) => byId.get(id)?.name ?? id).join(" / ")}
        </p>
      )}
      {message && <p className="ban-panel__message">{message}</p>}
    </section>
  );
}
