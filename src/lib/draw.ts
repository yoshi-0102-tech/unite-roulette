import { ROLES, type DrawResult, type Pokemon, type Role, type SlotConstraint } from "../data/types";

/** 配列からランダムに1つ選ぶ小さな道具。 */
function pickRandom<T>(items: T[]): T {
  const index = Math.floor(Math.random() * items.length);
  return items[index];
}

/** 元の配列を変更せず、要素をランダムな順番に並べる。 */
function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** 技候補からランダムに1つ選ぶ。まだ未登録なら「（未設定）」を返す。 */
function pickMove(moves: string[]): string {
  return moves.length > 0 ? pickRandom(moves) : "（未設定）";
}

/** 試合中に技変更できるポケモンの表示ラベル。 */
export const FREE_MOVE_LABEL = "自由（試合中変更可）";

/** ポケモンの特性（連動・自由）を考慮して技2つを決める。 */
function pickMoves(p: Pokemon): { move1: string; move2: string } {
  // 試合中変更可 → 抽選しない
  if (p.freeMoves) {
    return { move1: FREE_MOVE_LABEL, move2: FREE_MOVE_LABEL };
  }
  // 組み合わせ固定 → 同じ番号のペアを一緒に選ぶ
  if (p.linkedMoves && p.move1.length > 0 && p.move1.length === p.move2.length) {
    const index = Math.floor(Math.random() * p.move1.length);
    return { move1: p.move1[index], move2: p.move2[index] };
  }
  // 通常 → それぞれ独立に抽選
  return { move1: pickMove(p.move1), move2: pickMove(p.move2) };
}

/** 抽選が失敗したときに理由を返すための型。 */
export type DrawOutcome =
  | { ok: true; results: DrawResult[] }
  | { ok: false; error: string };

/** 制約の厳しい枠から探索し、成立する割り当てをランダムに1つ返す。 */
function assignPokemon(
  pool: Pokemon[],
  slots: SlotConstraint[],
): Pokemon[] | null {
  const order = slots
    .map((constraint, index) => ({ constraint, index }))
    .sort((a, b) => {
      const count = (constraint: SlotConstraint) =>
        pool.filter((p) => constraint === "any" || p.role === constraint)
          .length;
      return count(a.constraint) - count(b.constraint);
    });
  const assigned = new Array<Pokemon>(slots.length);
  const usedIds = new Set<string>();

  function visit(position: number): boolean {
    if (position === order.length) return true;
    const { constraint, index } = order[position];
    const candidates = shuffle(
      pool.filter(
        (p) =>
          !usedIds.has(p.id) &&
          (constraint === "any" || p.role === constraint),
      ),
    );

    for (const pokemon of candidates) {
      assigned[index] = pokemon;
      usedIds.add(pokemon.id);
      if (visit(position + 1)) return true;
      usedIds.delete(pokemon.id);
    }
    return false;
  }

  return visit(0) ? assigned : null;
}

/**
 * チーム抽選のメイン処理。
 *
 * @param pool      抽選対象になる全ポケモン
 * @param slots     各プレイヤー枠のしばり（"any" またはロール）。配列の長さ = 人数
 * @returns         成功なら results、失敗なら error 付き
 *
 * ルール:
 *  - 同じチーム内でポケモンは重複しない
 *  - 各ポケモンの move1 / move2 からそれぞれ1つずつランダムに技を選ぶ
 */
export function drawTeam(pool: Pokemon[], slots: SlotConstraint[]): DrawOutcome {
  const assigned = assignPokemon(pool, slots);
  if (!assigned) {
    return {
      ok: false,
      error:
        "指定された人数・ロール条件に割り当てられるポケモンが足りません。データを増やすか、ロール指定をゆるめてください。",
    };
  }

  const results = assigned.map((pokemon) => {
    const moves = pickMoves(pokemon);
    return {
      pokemon,
      chosenMove1: moves.move1,
      chosenMove2: moves.move2,
    };
  });

  return { ok: true, results };
}

export type BanSuggestion = Pokemon | null;

/** BAN投票候補を抽選する。各枠では「BANしない」も候補に含める。 */
export function drawBanCandidates(
  pool: Pokemon[],
  count: number,
  forbiddenIds: Iterable<string> = [],
): BanSuggestion[] {
  const forbidden = new Set(forbiddenIds);
  const seen = new Set<string>();
  const candidates = pool.filter((p) => {
    if (forbidden.has(p.id) || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  const usedIds = new Set<string>();
  const suggestions: BanSuggestion[] = [];
  for (let i = 0; i < count; i++) {
    const choices: BanSuggestion[] = [
      null,
      ...candidates.filter((p) => !usedIds.has(p.id)),
    ];
    const suggestion = pickRandom(choices);
    suggestions.push(suggestion);
    if (suggestion) usedIds.add(suggestion.id);
  }
  return suggestions;
}

export type BannedSlotsOutcome =
  | { ok: true; results: DrawResult[]; changedIndices: number[] }
  | { ok: false; error: string };

/** 確定BANに該当する枠だけを、他の枠を固定したまま一括で引き直す。 */
export function redrawBannedSlots(
  pool: Pokemon[],
  slots: SlotConstraint[],
  current: DrawResult[],
  bannedIds: Iterable<string>,
): BannedSlotsOutcome {
  const banned = new Set(bannedIds);
  const changedIndices = current
    .map((result, index) => (banned.has(result.pokemon.id) ? index : -1))
    .filter((index) => index >= 0);
  if (changedIndices.length === 0) {
    return { ok: true, results: current, changedIndices };
  }

  const fixedIds = new Set(
    current
      .filter((_, index) => !changedIndices.includes(index))
      .map((result) => result.pokemon.id),
  );
  const available = pool.filter(
    (p) => !banned.has(p.id) && !fixedIds.has(p.id),
  );
  const affectedSlots = changedIndices.map((index) => slots[index]);
  if (affectedSlots.some((slot) => slot === undefined)) {
    return { ok: false, error: "抽選時の人数・ロール条件が一致しません。" };
  }

  const assigned = assignPokemon(available, affectedSlots);
  if (!assigned) {
    return {
      ok: false,
      error:
        "確定BANを除くと編成を作れません。除外を減らすか、ロール指定をゆるめてください。",
    };
  }

  const results = [...current];
  changedIndices.forEach((index, assignedIndex) => {
    const pokemon = assigned[assignedIndex];
    const moves = pickMoves(pokemon);
    results[index] = {
      pokemon,
      chosenMove1: moves.move1,
      chosenMove2: moves.move2,
    };
  });
  return { ok: true, results, changedIndices };
}

/**
 * 型（ロール）だけを抽選する。
 * - "any" 枠はロールをランダムに1つ選ぶ
 * - ロール指定枠はそのまま返す（固定）
 * - チーム内の重複は許容する（実戦編成では同ロール2枚以上も普通のため）
 */
export function drawRoles(slots: SlotConstraint[]): Role[] {
  return slots.map((s) => (s === "any" ? pickRandom(ROLES) : s));
}

/** 1枠だけ振り直した結果を返すための型。 */
export type SlotOutcome =
  | { ok: true; result: DrawResult }
  | { ok: false; error: string };

/**
 * 指定した1枠だけを振り直す。
 * - 他の枠のポケモン、および振り直す本人の現在のポケモンを候補から除外する
 *   （「必ず別のポケモンに変わる」ことを保証するため）
 *
 * @param pool    抽選対象になる全ポケモン
 * @param slots   各プレイヤー枠のしばり
 * @param current 現在の抽選結果（振り直し対象を含む全員分）
 * @param index   振り直す枠のインデックス
 */
export function redrawSlot(
  pool: Pokemon[],
  slots: SlotConstraint[],
  current: DrawResult[],
  index: number,
): SlotOutcome {
  const constraint = slots[index];
  const excludedIds = new Set(current.map((r) => r.pokemon.id));

  const candidates = pool.filter((p) => {
    if (excludedIds.has(p.id)) return false;
    if (constraint === "any") return true;
    return p.role === constraint;
  });

  if (candidates.length === 0) {
    const label = constraint === "any" ? "おまかせ" : constraint;
    return {
      ok: false,
      error: `振り直せる候補（${label}）がいません。除外を減らすか、ロール指定をゆるめてください。`,
    };
  }

  const pokemon = pickRandom(candidates);
  const moves = pickMoves(pokemon);
  return {
    ok: true,
    result: { pokemon, chosenMove1: moves.move1, chosenMove2: moves.move2 },
  };
}

/** 型（ロール）のみモードで1枠だけ振り直す。現在と別のロールを返す。 */
export function redrawRole(current: Role): Role {
  const candidates = ROLES.filter((r) => r !== current);
  return pickRandom(candidates);
}
