import { useEffect, useRef, useState } from "react";
import {
  ROLES,
  type DrawMode,
  type DrawResult,
  type Pokemon,
  type Role,
  type SlotConstraint,
} from "../data/types";
import {
  drawBanCandidates,
  drawRoles,
  drawTeam,
  redrawBannedSlots,
  redrawRole,
  redrawSlot,
} from "../lib/draw";
import {
  loadExcludedIds,
  loadHistory,
  saveExcludedIds,
  saveHistory,
  type HistoryEntry,
} from "../lib/storage";
import { Confetti, type ConfettiHandle } from "./Confetti";
import { BanPanel } from "./BanPanel";
import { ExcludePicker } from "./ExcludePicker";
import { History } from "./History";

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

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// 抽選結果。モードによってポケモン付きかロールだけかが変わる。
type RouletteResults =
  | { kind: "pokemon"; withMoves: boolean; items: DrawResult[] }
  | { kind: "role"; items: Role[] };

// 演出のタイミング（ミリ秒）。
const ROLL_INTERVAL = 70; // 名前が切り替わる速さ
const FIRST_LOCK = 900; // 1人目が確定するまで
const LOCK_STEP = 650; // 次の1人が確定するまでの間隔（1人ずつじっくり見せる）
const REROLL_LOCK = 900; // 振り直し1件が確定するまで

/** 抽選画面。抽選対象のポケモン一覧を props で受け取る。 */
export function Roulette({ pokemon }: { pokemon: Pokemon[] }) {
  const [slots, setSlots] = useState<SlotConstraint[]>(() =>
    Array(5).fill("any"),
  );
  // プレイヤー名（常に5人分持ち、表示は人数分だけ）。
  const [names, setNames] = useState<string[]>(loadNames);
  const [mode, setMode] = useState<DrawMode>("full");
  const [banEnabled, setBanEnabled] = useState(false);
  const [banCount, setBanCount] = useState(2);
  const [banSuggestions, setBanSuggestions] = useState<Pokemon[]>([]);
  const [allyBanIds, setAllyBanIds] = useState<string[]>([]);
  const [opponentBanIds, setOpponentBanIds] = useState<string[]>([]);
  const [appliedBanIds, setAppliedBanIds] = useState<string[]>([]);
  const [banRerollingIndices, setBanRerollingIndices] = useState<number[]>([]);
  const [banMessage, setBanMessage] = useState<string | null>(null);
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
  // 直近の抽選履歴。
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);

  // タイマーを保持しておき、あとで確実に止められるようにする。
  const intervalRef = useRef<number | null>(null);
  const timeoutsRef = useRef<number[]>([]);
  // 紙吹雪の発射元にする、確定カードのDOM参照。
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const confettiRef = useRef<ConfettiHandle | null>(null);
  const resultsSectionRef = useRef<HTMLElement | null>(null);
  // 直前の lockedCount / rerollingIndex（紙吹雪の発火判定・履歴の二重記録防止用）。
  const prevLockedRef = useRef(0);
  const prevRerollingRef = useRef<number | null>(null);
  const recordedRef = useRef(false);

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

  function resetMatch() {
    clearTimers();
    confettiRef.current?.clear();
    setResults(null);
    setError(null);
    setLockedCount(0);
    setRerollingIndex(null);
    setBanRerollingIndices([]);
    setBanSuggestions([]);
    setAllyBanIds([]);
    setOpponentBanIds([]);
    setAppliedBanIds([]);
    setBanMessage(null);
    prevLockedRef.current = 0;
    prevRerollingRef.current = null;
    recordedRef.current = false;
  }

  // 除外中のキャラを取り除いた抽選対象プール。
  const excludedSet = new Set(excludedIds);
  const activePool = pokemon.filter((p) => !excludedSet.has(p.id));
  const banSuggestionSet = new Set(banSuggestions.map((p) => p.id));
  const appliedBanSet = new Set(appliedBanIds);
  const teamPool = activePool.filter(
    (p) => !banSuggestionSet.has(p.id) && !appliedBanSet.has(p.id),
  );

  // 候補不足エラーに、除外中キャラがある場合はヒントを追記する。
  function withExcludedHint(message: string): string {
    return excludedIds.length > 0 || banSuggestions.length > 0
      ? `${message}（除外やBAN投票候補を減らすのも有効です）`
      : message;
  }

  function changeCount(count: number) {
    if (slots.length === count) return;
    resetMatch();
    setSlots((prev) => {
      const next = [...prev];
      while (next.length < count) next.push("any");
      next.length = count;
      return next;
    });
  }

  function changeSlot(index: number, value: SlotConstraint) {
    if (slots[index] === value) return;
    resetMatch();
    setSlots((prev) => prev.map((s, i) => (i === index ? value : s)));
  }

  function changeName(index: number, value: string) {
    setNames((prev) => prev.map((n, i) => (i === index ? value : n)));
  }

  function changeMode(next: DrawMode) {
    if (mode === next) return;
    resetMatch();
    setMode(next);
  }

  function changeBanEnabled(enabled: boolean) {
    if (banEnabled === enabled) return;
    resetMatch();
    setBanEnabled(enabled);
  }

  function changeBanCount(count: number) {
    if (banCount === count) return;
    resetMatch();
    setBanCount(count);
  }

  function changeExcludedIds(ids: string[]) {
    resetMatch();
    setExcludedIds(ids);
  }

  function changeAllyBanIds(ids: string[]) {
    setAllyBanIds(ids);
    setBanMessage(null);
  }

  function changeOpponentBanIds(ids: string[]) {
    setOpponentBanIds(ids);
    setBanMessage(null);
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
    resetMatch();

    if (mode === "roleOnly") {
      const roles = drawRoles(slots);
      const suggestions = banEnabled
        ? drawBanCandidates(pokemon, banCount)
        : [];
      if (suggestions === null) {
        setError("BAN投票候補にできるポケモンが足りません。");
        return;
      }
      setError(null);
      setBanSuggestions(suggestions);
      setResults({ kind: "role", items: roles });
      startRollAnimation(roles.length);
      scrollToResults();
      return;
    }

    const outcome = drawTeam(activePool, slots);
    if (!outcome.ok) {
      setResults(null);
      setError(withExcludedHint(outcome.error));
      return;
    }
    const suggestions = banEnabled
      ? drawBanCandidates(
          pokemon,
          banCount,
          outcome.results.map((result) => result.pokemon.id),
        )
      : [];
    if (suggestions === null) {
      setResults(null);
      setError("チームと重複しないBAN投票候補を確保できません。");
      return;
    }
    setError(null);
    setBanSuggestions(suggestions);
    setResults({
      kind: "pokemon",
      withMoves: mode === "full",
      items: outcome.results,
    });
    startRollAnimation(outcome.results.length);
    scrollToResults();
  }

  function scrollToResults() {
    requestAnimationFrame(() => {
      resultsSectionRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      });
    });
  }

  // 演出中（まだ全員は確定していない）かどうか。
  const rolling = results !== null && lockedCount < results.items.length;
  const busy =
    rolling || rerollingIndex !== null || banRerollingIndices.length > 0;

  // 確定カードの中心座標から紙吹雪を発射する。
  function burstAt(index: number, big: boolean) {
    const el = cardRefs.current[index];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    confettiRef.current?.burst(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      big ? { count: 90, power: 9 } : { count: 22, power: 6 },
    );
  }

  function historyItemsFrom(r: RouletteResults): HistoryEntry["items"] {
    if (r.kind === "role") {
      return r.items.map((role) => ({ name: role, role }));
    }
    return r.items.map((item) => ({
      name: item.pokemon.name,
      role: item.pokemon.role,
      ...(r.withMoves
        ? { move1: item.chosenMove1, move2: item.chosenMove2 }
        : {}),
    }));
  }

  function updateLatestHistory(nextResults: RouletteResults) {
    if (!recordedRef.current) return;
    const updatedItems = historyItemsFrom(nextResults);
    setHistory((h) => {
      if (h.length === 0) return h;
      const next = [{ ...h[0], items: updatedItems }, ...h.slice(1)];
      saveHistory(next);
      return next;
    });
  }

  // 全員確定のたびに、増えた分だけ紙吹雪を出し、最後まで確定したら履歴に記録する。
  useEffect(() => {
    if (!results) {
      prevLockedRef.current = 0;
      return;
    }
    const prev = prevLockedRef.current;
    if (lockedCount > prev) {
      const isFinal = lockedCount === results.items.length;
      for (let i = prev; i < lockedCount; i++) {
        burstAt(i, isFinal);
      }
      if (isFinal && !recordedRef.current) {
        recordedRef.current = true;
        const entry: HistoryEntry = {
          at: Date.now(),
          mode,
          items: historyItemsFrom(results),
        };
        setHistory((h) => {
          const next = [entry, ...h].slice(0, 5);
          saveHistory(next);
          return next;
        });
      }
    }
    prevLockedRef.current = lockedCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedCount, results]);

  // 振り直しが完了した（裏から表へ戻った）瞬間に小さく紙吹雪を出す。
  useEffect(() => {
    const prev = prevRerollingRef.current;
    if (prev !== null && rerollingIndex === null) {
      burstAt(prev, false);
    }
    prevRerollingRef.current = rerollingIndex;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rerollingIndex]);

  function handleReroll(index: number) {
    if (!results || busy) return;

    let nextResults: RouletteResults;
    if (results.kind === "role") {
      const next = redrawRole(results.items[index]);
      const items = results.items.map((r, i) => (i === index ? next : r));
      nextResults = { kind: "role", items };
      setError(null);
      setResults(nextResults);
    } else {
      const outcome = redrawSlot(teamPool, slots, results.items, index);
      if (!outcome.ok) {
        setError(withExcludedHint(outcome.error));
        return;
      }
      const items = results.items.map((r, i) =>
        i === index ? outcome.result : r,
      );
      nextResults = { ...results, items };
      setError(null);
      setResults(nextResults);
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
      updateLatestHistory(nextResults);
    }, REROLL_LOCK);
    timeoutsRef.current.push(id);
  }

  function handleApplyBans() {
    if (!results || busy) return;
    const confirmedIds = [...new Set([...allyBanIds, ...opponentBanIds])];

    if (results.kind === "role") {
      setAppliedBanIds(confirmedIds);
      setBanMessage(
        confirmedIds.length > 0
          ? "確定BANを記録しました。型のみモードの結果は変更しません。"
          : "確定BANを解除しました。",
      );
      return;
    }

    const candidatePool = activePool.filter(
      (p) => !banSuggestionSet.has(p.id),
    );
    const outcome = redrawBannedSlots(
      candidatePool,
      slots,
      results.items,
      confirmedIds,
    );
    if (!outcome.ok) {
      setError(withExcludedHint(outcome.error));
      return;
    }

    setAppliedBanIds(confirmedIds);
    setError(null);
    if (outcome.changedIndices.length === 0) {
      setBanMessage(
        confirmedIds.length > 0
          ? "確定BANを反映しました。仮チームへの影響はありません。"
          : "確定BANを解除しました。",
      );
      return;
    }

    const nextResults: RouletteResults = {
      ...results,
      items: outcome.results,
    };
    setResults(nextResults);
    setBanMessage(
      `BANされた${outcome.changedIndices.length}枠を振り直しました。`,
    );
    setBanRerollingIndices(outcome.changedIndices);
    intervalRef.current = window.setInterval(() => {
      setRollTick((tick) => tick + 1);
    }, ROLL_INTERVAL);
    const id = window.setTimeout(() => {
      setBanRerollingIndices([]);
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      updateLatestHistory(nextResults);
      requestAnimationFrame(() => {
        outcome.changedIndices.forEach((index) => burstAt(index, false));
      });
    }, REROLL_LOCK);
    timeoutsRef.current.push(id);
  }

  function handleClearHistory() {
    setHistory([]);
    saveHistory([]);
  }

  // パラパラ表示用に、ランダムなポケモン名を1つ返す。
  function randomName(): string {
    if (teamPool.length === 0) return "？";
    return teamPool[Math.floor(Math.random() * teamPool.length)].name;
  }

  // パラパラ表示用に、ランダムなロール名を1つ返す。
  function randomRole(): Role {
    return ROLES[Math.floor(Math.random() * ROLES.length)];
  }

  const rerollDisabled = busy;

  return (
    <>
      <Confetti ref={confettiRef} />

      <section className="panel">
        <div className="field">
          <span className="field__label">抽選モード</span>
          <div className="mode-buttons">
            {MODE_OPTIONS.map((opt) => (
              <button
                type="button"
                key={opt.value}
                className={
                  "count-buttons__btn" +
                  (mode === opt.value ? " count-buttons__btn--active" : "")
                }
                aria-pressed={mode === opt.value}
                disabled={busy}
                onClick={() => changeMode(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">BANルーレット</span>
          <div className="ban-settings">
            <div className="mode-buttons">
              {[false, true].map((enabled) => (
                <button
                  type="button"
                  key={String(enabled)}
                  className={
                    "count-buttons__btn" +
                    (banEnabled === enabled ? " count-buttons__btn--active" : "")
                  }
                  aria-pressed={banEnabled === enabled}
                  disabled={busy}
                  onClick={() => changeBanEnabled(enabled)}
                >
                  {enabled ? "BANあり" : "BANなし"}
                </button>
              ))}
            </div>
            {banEnabled && (
              <div className="ban-settings__count">
                <span>BAN投票候補数</span>
                <div className="count-buttons">
                  {[1, 2, 3].map((count) => (
                    <button
                      type="button"
                      key={count}
                      className={
                        "count-buttons__btn" +
                        (banCount === count ? " count-buttons__btn--active" : "")
                      }
                      aria-pressed={banCount === count}
                      disabled={busy}
                      onClick={() => changeBanCount(count)}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="field">
          <span className="field__label">人数</span>
          <div className="count-buttons">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                type="button"
                key={n}
                className={
                  "count-buttons__btn" +
                  (slots.length === n ? " count-buttons__btn--active" : "")
                }
                aria-pressed={slots.length === n}
                disabled={busy}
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
                  disabled={busy}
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
              onChange={changeExcludedIds}
            />
          </div>
        )}

        <button className="draw-btn" onClick={handleDraw} disabled={busy}>
          {busy ? "処理中…" : "🎲 抽選する"}
        </button>
      </section>

      {error && <p className="error">{error}</p>}

      {banEnabled && results && banSuggestions.length > 0 && (
        <BanPanel
          pokemon={pokemon}
          suggestions={banSuggestions}
          allyBanIds={allyBanIds}
          opponentBanIds={opponentBanIds}
          appliedBanIds={appliedBanIds}
          disabled={busy}
          message={banMessage}
          onAllyChange={changeAllyBanIds}
          onOpponentChange={changeOpponentBanIds}
          onApply={handleApplyBans}
        />
      )}

      {results && (
        <section className="results" ref={resultsSectionRef}>
          {results.kind === "pokemon"
            ? results.items.map((r, i) => {
                const isRolling =
                  i >= lockedCount ||
                  i === rerollingIndex ||
                  banRerollingIndices.includes(i);
                const showReroll = i < lockedCount;
                const playerName = names[i]?.trim();
                return (
                  <article
                    key={i}
                    ref={(el) => {
                      cardRefs.current[i] = el;
                    }}
                    className={
                      "result-card" +
                      (isRolling
                        ? " result-card--rolling"
                        : ` result-card--locked role-${r.pokemon.role}`)
                    }
                  >
                    <div className="result-card__flip">
                      <div className="result-card__face result-card__face--front">
                        <div className="result-card__head">
                          <span className="result-card__num">
                            {i + 1}P{playerName ? ` — ${playerName}` : ""}
                          </span>
                          <span className={`badge badge--${r.pokemon.role}`}>
                            {r.pokemon.role}
                          </span>
                        </div>
                        <h2 className="result-card__name">
                          {r.pokemon.name}
                        </h2>
                        {results.withMoves && (
                          <dl className="result-card__moves">
                            <div>
                              <dt>わざ1</dt>
                              <dd>{r.chosenMove1}</dd>
                            </div>
                            <div>
                              <dt>わざ2</dt>
                              <dd>{r.chosenMove2}</dd>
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
                      </div>
                      <div className="result-card__face result-card__face--back">
                        <div className="result-card__head">
                          <span className="result-card__num">
                            {i + 1}P{playerName ? ` — ${playerName}` : ""}
                          </span>
                          <span className="badge badge--rolling">抽選中</span>
                        </div>
                        <div className="result-card__pokeball" />
                        <p className="result-card__peek">{randomName()}</p>
                      </div>
                    </div>
                  </article>
                );
              })
            : results.items.map((role, i) => {
                const isRolling =
                  i >= lockedCount ||
                  i === rerollingIndex ||
                  banRerollingIndices.includes(i);
                const showReroll = i < lockedCount && slots[i] === "any";
                const playerName = names[i]?.trim();
                return (
                  <article
                    key={i}
                    ref={(el) => {
                      cardRefs.current[i] = el;
                    }}
                    className={
                      "result-card" +
                      (isRolling
                        ? " result-card--rolling"
                        : ` result-card--locked role-${role}`)
                    }
                  >
                    <div className="result-card__flip">
                      <div className="result-card__face result-card__face--front">
                        <div className="result-card__head">
                          <span className="result-card__num">
                            {i + 1}P{playerName ? ` — ${playerName}` : ""}
                          </span>
                          <span className={`badge badge--${role}`}>
                            {role}
                          </span>
                        </div>
                        <h2 className="result-card__name">{role}</h2>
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
                      </div>
                      <div className="result-card__face result-card__face--back">
                        <div className="result-card__head">
                          <span className="result-card__num">
                            {i + 1}P{playerName ? ` — ${playerName}` : ""}
                          </span>
                          <span className="badge badge--rolling">抽選中</span>
                        </div>
                        <div className="result-card__pokeball" />
                        <p className="result-card__peek">{randomRole()}</p>
                      </div>
                    </div>
                  </article>
                );
              })}
        </section>
      )}

      <History history={history} onClear={handleClearHistory} />
    </>
  );
}
