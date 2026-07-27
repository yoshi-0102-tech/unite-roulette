import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  spin: number;
  life: number; // 残り寿命（1→0）
};

export type ConfettiHandle = {
  /** (x, y) を中心に紙吹雪を発射する。座標はビューポート基準（clientX/Y 相当）。 */
  burst: (x: number, y: number, opts?: { count?: number; power?: number }) => void;
  /** 表示中の粒を全部消す。 */
  clear: () => void;
};

const DEFAULT_COUNT = 26;
const DEFAULT_POWER = 6;
const GRAVITY = 0.16;

/** 確定演出用の紙吹雪。fixed 全画面 Canvas 1枚 + requestAnimationFrame で描画する。 */
export const Confetti = forwardRef<ConfettiHandle>((_props, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number | null>(null);
  const colorsRef = useRef<string[]>(["#6c8cff", "#b06bff", "#ffd43b"]);

  // マウント時に一度、テーマの色トークンを読み取っておく（二重管理を避けるため）。
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const tokens = [
      "--role-atk",
      "--role-def",
      "--role-bal",
      "--role-spd",
      "--role-sup",
      "--accent",
      "--accent-2",
      "--hot-1",
      "--hot-2",
    ];
    const colors = tokens
      .map((t) => style.getPropertyValue(t).trim())
      .filter(Boolean);
    colors.push("#ffd43b"); // 確定時の金色
    if (colors.length > 0) colorsRef.current = colors;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    function resize() {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);

    function step() {
      if (!canvas) return;
      ctx!.clearRect(0, 0, canvas.width, canvas.height);

      const next: Particle[] = [];
      for (const p of particlesRef.current) {
        p.vy += GRAVITY;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.spin;
        p.life -= 0.014;
        if (p.life <= 0 || p.y > window.innerHeight + 40) continue;

        ctx!.save();
        ctx!.globalAlpha = Math.min(1, p.life * 1.5);
        ctx!.translate(p.x, p.y);
        ctx!.rotate(p.rotation);
        ctx!.fillStyle = p.color;
        ctx!.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx!.restore();
        next.push(p);
      }
      particlesRef.current = next;

      if (particlesRef.current.length > 0) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
      }
    }

    function ensureLoop() {
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(step);
      }
    }

    // burst/clear の実処理は effect クロージャ内に置き、ref に登録する。
    (canvas as unknown as { __ensureLoop?: () => void }).__ensureLoop =
      ensureLoop;

    return () => {
      window.removeEventListener("resize", resize);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  useImperativeHandle(ref, () => ({
    burst(x, y, opts) {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const count = opts?.count ?? DEFAULT_COUNT;
      const power = opts?.power ?? DEFAULT_POWER;
      const colors = colorsRef.current;

      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
        const speed = power * (0.5 + Math.random());
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 5,
          color: colors[Math.floor(Math.random() * colors.length)],
          rotation: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.5,
          life: 1,
        });
      }

      const canvas = canvasRef.current as unknown as
        | { __ensureLoop?: () => void }
        | null;
      canvas?.__ensureLoop?.();
    },
    clear() {
      particlesRef.current = [];
    },
  }));

  return (
    <canvas
      ref={canvasRef}
      className="confetti-canvas"
      aria-hidden="true"
    />
  );
});

Confetti.displayName = "Confetti";
