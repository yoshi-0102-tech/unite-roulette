import { useEffect, useRef, useState } from "react";
import {
  ROLES,
  type DrawMode,
  type DrawResult,
  type Pokemon,
  type Role,
  type SlotConstraint,
} from "../data/types";
import { drawRoles, drawTeam, redrawRole, redrawSlot } from "../lib/draw";
import { loadExcludedIds, saveExcludedIds } from "../lib/storage";
import { ExcludePicker } from "./ExcludePicker";

// しばりの選択肢。先頭は「おまかせ」。
const CONSTRAINT_OPTIONS: { value: SlotConstraint; label: string }[] = [
  { value: "any", label: "おまかせ" },
  ...ROLES.map((r) => ({ value: r, label: r })),
];

// 抽選モードの選択肢。
const MODE_OPTIONS: { value: DrawMode; label: string }[] = [
  { value: "full", label: "キャラ＋わざ" },
  { value: "pokemonOnly", label: "キャラのみ" },
  { value: "roleOnly", label: "型のみ" },
];

// プレイヤー名の保存キー。
const PLAYERS_KEY = "unite-roulette:players";

/** 保存済みのプレイヤー名（5人分）を読み込む。 */
function loadNames(): string[] {
  try {
    const raw = localStorage.getItem(PLAYERS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      const names = parsed.map(String).slice(0, 5);
      while (names.length < 5) names.push("");
      return names;
    }
  } catch {
    // 壊れていたら初期値にフォールバック
  }
  return Array(5).fill("");
}

// 抽選結果。モードによってポケモン付きかロールだけかが変わる。
type RouletteResults =
  | { kind: "pokemon"; withMoves: boolean; items: DrawResult[] }
  | { kind: "role"; items: Role[] };

// 演出のタイミング（ミリ秒）。
const ROLL_INTERVAL = 70; // 名前が切り替わる速さ
const FIRST_LOCK = 700; // 1人目が確定するまで
const LOCK_STEP = 260; // 次の1人が確定するまでの間隔
const REROLL_LOCK = 700; // 振り直し1件が確定するまで

/** 抽選画面。抽選対象のポケモン一覧を props で受け取る。 */
export function Roulette({ pokemon }: { pokemon: Pokemon[] }) {
  const [slots, setSlots] = useState<SlotConstraint[]>(() =>
    Array(5).fill("any"),
  );
  // プレイヤー名（常に5人分持ち、表示は人数分だけ）。
  const [names, setNames] = useState<string[]>(loadNames);
  const [mode, setMode] = useState<DrawMode>("full");
  // 今回使わないキャラ（未所持など）のID一覧。
  const [excludedIds, setExcludedIds] = useState<string[]>(loadExcludedIds);
  const [results, setResults] = useState<RouletteResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 何人目まで「確定済み」か。演出中は少しずつ増えていく。
  const [lockedCount, setLockedCount] = useState(0);
  // 振り直し中の枠（1枠だけパラパラさせる）。
  const [rerollingIndex, setRerollingIndex] = useState<number | null>(null);
  // 名前をパラパラ切り替えるための再描画トリガー（値は使わない）。
  const [, setRollTick] = useState(0);

  // タイマーを保持しておき、あとで確実に止められるようにする。
  const intervalRef = useRef<number | null>(null);
  const timeoutsRef = useRef<number[]>([]);

  // プレイヤー名は変わるたびに保存する。
  useEffect(() => {
    localStorage.setItem(PLAYERS_KEY, JSON.stringify(names));
  }, [names]);

  // 除外リストは変わるたびに保存する。
  useEffect(() => {
    saveExcludedIds(excludedIds);
  }, [excludedIds]);

  function clearTimers() {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    timeoutsRef.current.forEach(clearTimeout);
    timeoutsRef.current = [];
  }

  // 画面から消えるときにタイマーを掃除する（後始末）。
  useEffect(() => clearTimers, []);

  // 除外中のキャラを取り除いた抽選対象プール。
  const excludedSet = new Set(excludedIds);
  const activePool = pokemon.filter((p) => !excludedSet.has(p.id));

  // 候補不足エラーに、除外中キャラがある場合はヒントを追記する。
  function withExcludedHint(message: string): string {
    return excludedIds.length > 0
      ? `${message}（除外中のキャラを減らすのも有効です）`
      : message;
  }

  function changeCount(count: number) {
    setSlots((prev) => {
      const next = [...prev];
      while (next.length < count) next.push("any");
      next.length = count;
      return next;
    });
  }

  function changeSlot(index: number, value: SlotConstraint) {
    setSlots((prev) => prev.map((s, i) => (i === index ? value : s)));
  }

  function changeName(index: number, value: string) {
    setNames((prev) => prev.map((n, i) => (i === index ? value : n)));
  }

  function changeMode(next: DrawMode) {
    setMode(next);
    setResults(null);
    setError(null);
    clearTimers();
    setRerollingIndex(null);
  }

  function startRollAnimation(count: number) {
    setLockedCount(0);
    intervalRef.current = window.setInterval(() => {
      setRollTick((t) => t + 1);
    }, ROLL_INTERVAL);

    for (let i = 0; i < count; i++) {
      const id = window.setTimeout(() => {
        setLockedCount(i + 1);
        if (i === count - 1 && intervalRef.current !== null) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      }, FIRST_LOCK + i * LOCK_STEP);
      timeoutsRef.current.push(id);
    }
  }

  function handleDraw() {
    clearTimers();
    setRerollingIndex(null);

    if (mode === "roleOnly") {
      const roles = drawRoles(slots);
      setError(null);
      setResults({ kind: "role", items: roles });
      startRollAnimation(roles.length);
      return;
    }

    const outcome = drawTeam(activePool, slots);
    if (!outcome.ok) {
      setResults(null);
      setError(withExcludedHint(outcome.error));
      return;
    }
    setError(null);
    setResults({
      kind: "pokemon",
      withMoves: mode === "full",
      items: outcome.results,
    });
    startRollAnimation(outcome.results.length);
  }

  // 演出中（まだ全員は確定していない）かどうか。
  const rolling = results !== null && lockedCount < results.items.length;

  function handleReroll(index: number) {
    if (!results || rolling || rerollingIndex !== null) return;

    if (results.kind === "role") {
      const next = redrawRole(results.items[index]);
      const items = results.items.map((r, i) => (i === index ? next : r));
      setError(null);
      setResults({ kind: "role", items });
    } else {
      const outcome = redrawSlot(activePool, slots, results.items, index);
      if (!outcome.ok) {
        setError(withExcludedHint(outcome.error));
        return;
      }
      const items = results.items.map((r, i) =>
        i === index ? outcome.result : r,
      );
      setError(null);
      setResults({ ...results, items });
    }

    setRerollingIndex(index);
    intervalRef.current = window.setInterval(() => {
      setRollTick((t) => t + 1);
    }, ROLL_INTERVAL);
    const id = window.setTimeout(() => {
      setRerollingIndex(null);
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }, REROLL_LOCK);
    timeoutsRef.current.push(id);
  }

  // パラパラ表示用に、ランダムなポケモン名を1つ返す。
  function randomName(): string {
    if (activePool.length === 0) return "？";
    return activePool[Math.floor(Math.random() * activePool.length)].name;
  }

  // パラパラ表示用に、ランダムなロール名を1つ返す。
  function randomRole(): Role {
    return ROLES[Math.floor(Math.random() * ROLES.length)];
  }

  const rerollDisabled = rolling || rerollingIndex !== null;

  return (
    <>
      <section className="panel">
        <div className="field">
          <span className="field__label">抽選モード</span>
          <div className="mode-buttons">
            {MODE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={
                  "count-buttons__btn" +
                  (mode === opt.value ? " count-buttons__btn--active" : "")
                }
                onClick={() => changeMode(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">人数</span>
          <div className="count-buttons">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                className={
                  "count-buttons__btn" +
                  (slots.length === n ? " count-buttons__btn--active" : "")
                }
                onClick={() => changeCount(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">プレイヤー名とロール指定</span>
          <div className="slots">
            {slots.map((slot, i) => (
              <div key={i} className="slots__item">
                <span className="slots__num">{i + 1}P</span>
                <input
                  className="slots__name"
                  placeholder={`プレイヤー${i + 1}（任意）`}
                  value={names[i]}
                  onChange={(e) => changeName(i, e.target.value)}
                />
                <select
                  value={slot}
                  onChange={(e) =>
                    changeSlot(i, e.target.value as SlotConstraint)
                  }
                >
                  {CONSTRAINT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>

        {mode !== "roleOnly" && (
          <div className="field">
            <ExcludePicker
              pokemon={pokemon}
              excludedIds={excludedIds}
              onChange={setExcludedIds}
            />
          </div>
        )}

        <button className="draw-btn" onClick={handleDraw} disabled={rolling}>
          {rolling ? "抽選中…" : "🎲 抽選する"}
        </button>
      </section>

      {error && <p className="error">{error}</p>}

      {results && (
        <section className="results">
          {results.kind === "pokemon"
            ? results.items.map((r, i) => {
                const isRolling = i >= lockedCount || i === rerollingIndex;
                const showReroll = i < lockedCount;
                const playerName = names[i]?.trim();
                return (
                  <article
                    key={i}
                    className={
                      "result-card" +
                      (isRolling
                        ? " result-card--rolling"
                        : ` result-card--locked role-${r.pokemon.role}`)
                    }
                  >
                    <div className="result-card__head">
                      <span className="result-card__num">
                        {i + 1}P{playerName ? ` — ${playerName}` : ""}
                      </span>
                      {isRolling ? (
                        <span className="badge badge--rolling">抽選中</span>
                      ) : (
                        <span className={`badge badge--${r.pokemon.role}`}>
                          {r.pokemon.role}
                        </span>
                      )}
                    </div>
                    <h2 className="result-card__name">
                      {isRolling ? randomName() : r.pokemon.name}
                    </h2>
                    {results.withMoves && (
                      <dl className="result-card__moves">
                        <div>
                          <dt>わざ1</dt>
                          <dd>{isRolling ? "—" : r.chosenMove1}</dd>
                        </div>
                        <div>
                          <dt>わざ2</dt>
                          <dd>{isRolling ? "—" : r.chosenMove2}</dd>
                        </div>
                      </dl>
                    )}
                    {showReroll && (
                      <button
                        type="button"
                        className="result-card__redraw"
                        onClick={() => handleReroll(i)}
                        disabled={rerollDisabled}
                      >
                        ↻ 振り直し
                      </button>
                    )}
                  </article>
                );
              })
            : results.items.map((role, i) => {
                const isRolling = i >= lockedCount || i === rerollingIndex;
                const showReroll = i < lockedCount && slots[i] === "any";
                const playerName = names[i]?.trim();
                return (
                  <article
                    key={i}
                    className={
                      "result-card" +
                      (isRolling
                        ? " result-card--rolling"
                        : ` result-card--locked role-${role}`)
                    }
                  >
                    <div className="result-card__head">
                      <span className="result-card__num">
                        {i + 1}P{playerName ? ` — ${playerName}` : ""}
                      </span>
                      {isRolling ? (
                        <span className="badge badge--rolling">抽選中</span>
                      ) : (
                        <span className={`badge badge--${role}`}>{role}</span>
                      )}
                    </div>
                    <h2 className="result-card__name">
                      {isRolling ? randomRole() : role}
                    </h2>
                    {showReroll && (
                      <button
                        type="button"
                        className="result-card__redraw"
                        onClick={() => handleReroll(i)}
                        disabled={rerollDisabled}
                      >
                        ↻ 振り直し
                      </button>
                    )}
                  </article>
                );
              })}
        </section>
      )}
    </>
  );
}
