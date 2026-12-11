import { useEffect, useMemo, useRef, useState } from "react";
import { dataBR, mesCurto } from "./dados";

interface Props {
  titulo: string;
  pontos: { d: string; v: number }[];
  formatar: (v: number) => string;
  mensal?: boolean;
  /** Linha em degraus (a meta Selic muda em saltos, nas reuniões do Copom). */
  degrau?: boolean;
  /** Desenha a linha do zero (útil para juro real, que pode ficar negativo). */
  zero?: boolean;
  nota?: string;
}

const ALTURA = 210;
const M = { t: 12, r: 12, b: 26, l: 48 };

function ticks(min: number, max: number, n = 4): number[] {
  const bruto = (max - min) / n || 1;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= bruto) ?? bruto;
  const out: number[] = [];
  for (let t = Math.ceil(min / passo) * passo; t <= max + 1e-9; t += passo) out.push(Number(t.toFixed(10)));
  return out;
}

/**
 * Gráfico de linha em SVG, feito à mão: uma série por gráfico (sem eixo duplo),
 * grade discreta, linha de 2px e tooltip com cruz ao passar o mouse ou o dedo.
 */
export function Grafico({ titulo, pontos, formatar, mensal, degrau, zero, nota }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(520);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setLargura(Math.max(260, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    if (pontos.length < 2) return null;
    const t0 = Date.parse(pontos[0].d);
    const t1 = Date.parse(pontos[pontos.length - 1].d);
    let min = Math.min(...pontos.map((p) => p.v));
    let max = Math.max(...pontos.map((p) => p.v));
    if (zero) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    const folga = (max - min) * 0.08 || 1;
    const ys = ticks(min - folga, max + folga);
    const lo = Math.min(ys[0], min);
    const hi = Math.max(ys[ys.length - 1], max);
    const w = largura - M.l - M.r;
    const h = ALTURA - M.t - M.b;
    const x = (d: string) => M.l + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * w;
    const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo || 1)) * h;
    let path = "";
    pontos.forEach((p, i) => {
      const px = x(p.d).toFixed(1);
      const py = y(p.v).toFixed(1);
      if (i === 0) path = `M${px} ${py}`;
      else path += degrau ? `H${px}V${py}` : `L${px} ${py}`;
    });
    const anoIni = new Date(t0).getUTCFullYear();
    const anoFim = new Date(t1).getUTCFullYear();
    const passoAno = Math.max(1, Math.ceil((anoFim - anoIni) / Math.max(2, Math.floor(w / 70))));
    const anos: number[] = [];
    for (let a = anoIni + 1; a <= anoFim; a += passoAno) anos.push(a);
    return { x, y, ys, path, anos, w };
  }, [pontos, largura, degrau, zero]);

  function mover(clientX: number) {
    if (!g || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = clientX - r.left;
    // busca binária do ponto mais próximo no eixo x
    let a = 0;
    let b = pontos.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (g.x(pontos[m].d) < px) a = m;
      else b = m;
    }
    setHover(Math.abs(g.x(pontos[a].d) - px) < Math.abs(g.x(pontos[b].d) - px) ? a : b);
  }

  const ultimo = pontos[pontos.length - 1];
  const p = hover !== null ? pontos[hover] : null;
  return (
    <figure className="card grafico">
      <figcaption>
        <h3>{titulo}</h3>
        {ultimo && (
          <span className="muted small">
            último: <strong>{formatar(ultimo.v)}</strong> em {mensal ? mesCurto(ultimo.d) : dataBR(ultimo.d)}
          </span>
        )}
      </figcaption>
      <div
        ref={ref}
        className="plot"
        onMouseMove={(e) => mover(e.clientX)}
        onMouseLeave={() => setHover(null)}
        onTouchMove={(e) => mover(e.touches[0].clientX)}
        onTouchEnd={() => setHover(null)}
      >
        {g ? (
          <svg width={largura} height={ALTURA} role="img" aria-label={`${titulo}: último valor ${ultimo ? formatar(ultimo.v) : ""}`}>
            {g.ys.map((t) => (
              <g key={t}>
                <line x1={M.l} x2={largura - M.r} y1={g.y(t)} y2={g.y(t)} className={zero && t === 0 ? "eixo-zero" : "grade"} />
                <text x={M.l - 6} y={g.y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
                  {formatar(t)}
                </text>
              </g>
            ))}
            {g.anos.map((a) => {
              const xx = g.x(`${a}-01-01`);
              return (
                <text key={a} x={xx} y={ALTURA - 8} className="tick" textAnchor="middle">
                  {a}
                </text>
              );
            })}
            <path d={g.path} className="linha" />
            {p && (
              <g>
                <line x1={g.x(p.d)} x2={g.x(p.d)} y1={M.t} y2={ALTURA - M.b} className="cruz" />
                <circle cx={g.x(p.d)} cy={g.y(p.v)} r={4.5} className="ponto" />
              </g>
            )}
          </svg>
        ) : (
          <p className="muted">Sem dados suficientes neste período.</p>
        )}
        {p && g && (
          <div className="tooltip" style={{ left: Math.min(Math.max(g.x(p.d), 70), largura - 70), top: g.y(p.v) }}>
            <span className="muted">{mensal ? mesCurto(p.d) : dataBR(p.d)}</span>
            <strong>{formatar(p.v)}</strong>
          </div>
        )}
      </div>
      {nota && <p className="muted small nota">{nota}</p>}
    </figure>
  );
}
