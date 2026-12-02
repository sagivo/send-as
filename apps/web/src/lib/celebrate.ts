/** Dependency-free confetti burst plus a dismissible "you're all set" card. Shown once after a successful payment. */

const COLORS = ["#6366f1", "#22c55e", "#f59e0b", "#ec4899", "#06b6d4", "#ef4444"];

type Piece = { x: number; y: number; vx: number; vy: number; size: number; rot: number; vr: number; color: string };

function confetti(canvas: HTMLCanvasElement, onDone: () => void) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return onDone();
  const dpr = window.devicePixelRatio || 1;
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);

  const w = () => window.innerWidth;
  const h = () => window.innerHeight;
  const pieces: Piece[] = [];
  const burst = (originX: number, dir: number) => {
    for (let i = 0; i < 90; i++) {
      const angle = -Math.PI / 2 + dir * (Math.random() * 0.9);
      const speed = 9 + Math.random() * 10;
      pieces.push({
        x: originX,
        y: h() * 0.85,
        vx: Math.cos(angle) * speed * (0.6 + Math.random() * 0.8),
        vy: Math.sin(angle) * speed,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.4,
        color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
      });
    }
  };
  burst(w() * 0.1, 1);
  burst(w() * 0.9, -1);
  const second = setTimeout(() => {
    burst(w() * 0.3, 1);
    burst(w() * 0.7, -1);
  }, 450);

  const end = performance.now() + 5000;
  const frame = (now: number) => {
    ctx.clearRect(0, 0, w(), h());
    for (const p of pieces) {
      p.vy += 0.28;
      p.vx *= 0.992;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, (end - now) / 1000));
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (now < end && pieces.some((p) => p.y < h() + 40)) requestAnimationFrame(frame);
    else {
      clearTimeout(second);
      window.removeEventListener("resize", resize);
      onDone();
    }
  };
  requestAnimationFrame(frame);
}

export function celebratePayment(message = "You can now use Send As.") {
  if (document.getElementById("celebration")) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const overlay = document.createElement("div");
  overlay.id = "celebration";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "celebration-title");
  overlay.className =
    "fixed inset-0 z-[110] flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm transition-opacity duration-300 opacity-0";

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "pointer-events-none absolute inset-0 size-full";

  const card = document.createElement("div");
  card.className = "card relative w-full max-w-sm p-6 text-center shadow-xl sm:p-8";
  const emoji = document.createElement("div");
  emoji.className = "text-5xl";
  emoji.setAttribute("aria-hidden", "true");
  emoji.textContent = "🎉";
  const title = document.createElement("h2");
  title.id = "celebration-title";
  title.className = "mt-3 text-2xl font-bold tracking-tight";
  title.textContent = "Payment successful!";
  const body = document.createElement("p");
  body.className = "mt-2 text-muted-foreground";
  body.textContent = message;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-primary btn-lg mt-6 w-full";
  button.textContent = "Let's go";
  card.append(emoji, title, body, button);
  overlay.append(canvas, card);

  const previouslyFocused = document.activeElement as HTMLElement | null;
  const close = () => {
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("opacity-0");
    setTimeout(() => overlay.remove(), 300);
    previouslyFocused?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    if (e.key === "Tab") {
      e.preventDefault();
      button.focus();
    }
  };
  button.addEventListener("click", close);
  document.addEventListener("keydown", onKey);

  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.remove("opacity-0"));
  button.focus();
  if (!reduceMotion) confetti(canvas, () => canvas.remove());
}
