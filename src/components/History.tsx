import type { HistoryEntry } from "../lib/storage";

const MODE_LABEL: Record<HistoryEntry["mode"], string> = {
  full: "キャラ＋わざ",
  pokemonOnly: "キャラのみ",
  roleOnly: "型のみ",
};

function formatTime(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

type Props = {
  history: HistoryEntry[];
  onClear: () => void;
};

/** 直近の抽選結果をスタック表示する（「さっきの編成なんだっけ」対策）。 */
export function History({ history, onClear }: Props) {
  if (history.length === 0) return null;

  return (
    <section className="history">
      <div className="history__head">
        <span className="field__label">🕘 抽選履歴</span>
        <button type="button" className="history__clear" onClick={onClear}>
          履歴を消す
        </button>
      </div>
      <div className="history__list">
        {history.map((entry, i) => (
          <details key={entry.at} className="history__entry" open={i === 0}>
            <summary className="history__summary">
              <span className="history__time">{formatTime(entry.at)}</span>
              <span className="history__mode">{MODE_LABEL[entry.mode]}</span>
              <span className="history__chips">
                {entry.items.map((it, j) => (
                  <span
                    key={j}
                    className={`history__dot role-${it.role}`}
                    title={it.name}
                  />
                ))}
              </span>
            </summary>
            <ul className="history__detail">
              {entry.items.map((it, j) => (
                <li key={j}>
                  <span className={`history__dot role-${it.role}`} />
                  {it.name}
                  {(it.move1 || it.move2) && (
                    <span className="history__moves">
                      {[it.move1, it.move2].filter(Boolean).join(" / ")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}
