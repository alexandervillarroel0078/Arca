import { useState } from "react";
import { Cargando, ErrorCaja, Tarjeta, useCarga } from "../../core/ui";
import { resumenCuenta, type Agrupacion, type Cuenta, type TramoCuenta } from "./api";
import { formatearTexto, type Moneda } from "./montos";
import {
  AGRUPACIONES, AGRUPACION_POR_DEFECTO, aproximado, etiquetaTramo, largo, maximoBarras, mesDeTramo, opcionDe, puntosSaldo,
  tieneAparte, tramoTocable,
} from "./graficas";

const ANCHO = 320;
const ALTO = 120;

type Formato = (t: string) => string;

/**
 * Gráficas de UNA cuenta por tramos CALENDARIO (día, semana de lunes a domingo, mes o año): evolución del saldo al
 * cierre de cada tramo y lo que entró y salió. Tocar un día, una semana o un mes lleva el detalle a ese mes (el año
 * solo se mira). `version` cambia cuando el detalle se recarga.
 * Cada gráfica tiene su versión en texto: el color y la forma nunca son lo único que informa.
 */
export default function GraficasCuenta({ cuenta, mesElegido, alElegirMes, version }: {
  cuenta: Pick<Cuenta, "id" | "moneda">;
  mesElegido: string;
  alElegirMes: (mes: string) => void;
  version: number;
}) {
  const [agrupar, setAgrupar] = useState<Agrupacion>(AGRUPACION_POR_DEFECTO);
  const [cantidad, setCantidad] = useState(opcionDe(AGRUPACION_POR_DEFECTO).porDefecto);
  const q = useCarga(() => resumenCuenta(cuenta.id, agrupar, cantidad), [cuenta.id, agrupar, cantidad, version]);
  const moneda = cuenta.moneda as Moneda;
  const f: Formato = (t) => formatearTexto(t, moneda);
  const opcion = opcionDe(agrupar);
  // la respuesta que se muestra debe ser de la agrupación elegida (mientras llega la nueva no se mezclan)
  const datos = q.datos?.agrupar === agrupar ? q.datos : null;

  const elegirAgrupacion = (a: Agrupacion) => {
    setAgrupar(a);
    setCantidad(opcionDe(a).porDefecto);
  };

  return (
    <section aria-label="Gráficas de la cuenta" data-testid="graficas-cuenta" className="space-y-3">
      <Selector etiqueta="Agrupar por" columnas={AGRUPACIONES.length}
        opciones={AGRUPACIONES.map((o) => ({ valor: o.valor, texto: o.nombre }))} valor={agrupar} alElegir={elegirAgrupacion} />
      {opcion.cantidades.length > 0 && (
        <Selector etiqueta="Cuánto mostrar" columnas={opcion.cantidades.length}
          opciones={opcion.cantidades.map((n) => ({ valor: n, texto: `${n} ${opcion.unidad}` }))} valor={cantidad} alElegir={setCantidad} />
      )}

      <ErrorCaja mensaje={q.error} />
      {q.cargando && !datos && <Cargando texto="Cargando gráficas..." />}
      {datos && datos.tramos.length > 0 && (
        <>
          <SaldoPorTramo tramos={datos.tramos} agrupar={agrupar} f={f} />
          {agrupar === "dia"
            ? <BarrasPorDia key={`${datos.tramos[0].inicio}-${datos.tramos.length}`} tramos={datos.tramos} f={f} alElegirMes={alElegirMes} />
            : <EntradasSalidas tramos={datos.tramos} agrupar={agrupar} f={f} mesElegido={mesElegido} alElegirMes={alElegirMes} />}
        </>
      )}
    </section>
  );
}

function Selector<T extends string | number>({ etiqueta, opciones, valor, alElegir, columnas }: {
  etiqueta: string;
  opciones: { valor: T; texto: string }[];
  valor: T;
  alElegir: (v: T) => void;
  columnas: number;
}) {
  return (
    <div role="radiogroup" aria-label={etiqueta} className="grid gap-1 bg-stone-200 rounded-xl p-1"
      style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }}>
      {opciones.map((o) => (
        <button key={o.valor} type="button" role="radio" aria-checked={valor === o.valor} onClick={() => alElegir(o.valor)}
          className={`min-h-[44px] rounded-lg text-sm font-semibold ${valor === o.valor ? "bg-white text-arca shadow-sm" : "text-stone-700"}`}>
          {o.texto}
        </button>
      ))}
    </div>
  );
}

function SaldoPorTramo({ tramos, agrupar, f }: { tramos: TramoCuenta[]; agrupar: Agrupacion; f: Formato }) {
  const { puntos, yCero } = puntosSaldo(tramos, ANCHO, ALTO);
  const ultimo = tramos[tramos.length - 1];
  const negativos = tramos.filter((t) => t.saldo_negativo);
  const descripcion = tramos.map((t) => `${etiquetaTramo(t, agrupar)}: ${f(t.saldo_cierre)}`).join("; ");
  return (
    <Tarjeta className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-titulo font-bold">Saldo al cierre de cada {opcionDe(agrupar).singular}</h3>
        <span data-testid="saldo-ultimo" className={`monto text-sm font-semibold whitespace-nowrap ${ultimo.saldo_negativo ? "text-red-700" : "text-stone-700"}`}>
          {ultimo.saldo_negativo && <span aria-hidden>⚠ </span>}{f(ultimo.saldo_cierre)}
        </span>
      </div>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="w-full h-32" role="img" aria-label={`Evolución del saldo. ${descripcion}`} data-testid="linea-saldo">
        <line x1={0} x2={ANCHO} y1={yCero} y2={yCero} className="stroke-stone-300" strokeDasharray="4 4" strokeWidth={1} />
        {puntos.length > 1 && (
          <polyline fill="none" className="stroke-arca" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"
            points={puntos.map((p) => `${p.x},${p.y}`).join(" ")} />
        )}
        {puntos.map((p, i) => (
          <circle key={tramos[i].inicio} cx={p.x} cy={p.y} r={p.negativo ? 5 : 4}
            className={p.negativo ? "fill-red-600 stroke-white" : "fill-arca stroke-white"} strokeWidth={1.5}
            data-negativo={p.negativo ? "true" : undefined} />
        ))}
      </svg>
      <div aria-hidden className="flex justify-between text-xs text-stone-600">
        <span>{etiquetaTramo(tramos[0], agrupar, true)}</span>
        {tramos.length > 1 && <span>{etiquetaTramo(ultimo, agrupar, true)}</span>}
      </div>
      {negativos.length > 0 && (
        <p className="text-sm text-red-700" data-testid="meses-negativos">
          <span aria-hidden>⚠ </span>Cerró en negativo: {negativos.map((t) => etiquetaTramo(t, agrupar)).join(", ")}
        </p>
      )}
    </Tarjeta>
  );
}

const Leyenda = () => (
  <ul aria-label="Leyenda de las barras" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-700">
    <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-5 rounded-full bg-arca" />Entró</li>
    <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-5 rounded-full bg-red-600" />Salió</li>
  </ul>
);

function Neto({ t, f }: { t: TramoCuenta; f: Formato }) {
  const neto = aproximado(t.variacion);
  return <span className={`monto whitespace-nowrap ${neto < 0 ? "text-red-700" : "text-stone-600"}`}>{neto > 0 ? "+" : ""}{f(t.variacion)}</span>;
}

function Aparte({ t, f }: { t: TramoCuenta; f: Formato }) {
  if (!tieneAparte(t)) return null;
  return (
    <span className="monto block text-xs text-stone-600" data-testid="aparte-mes">
      Aparte: traspasos +{f(t.traspasos_entrada)} / −{f(t.traspasos_salida)} · ajustes {f(t.ajustes)}
    </span>
  );
}

/** Semana, mes y año: una fila por tramo (el más reciente arriba) con dos barras horizontales. */
function EntradasSalidas({ tramos, agrupar, f, mesElegido, alElegirMes }: {
  tramos: TramoCuenta[];
  agrupar: Exclude<Agrupacion, "dia">;
  f: Formato;
  mesElegido: string;
  alElegirMes: (mes: string) => void;
}) {
  const max = maximoBarras(tramos);
  const tocable = tramoTocable(agrupar);
  const { singular } = opcionDe(agrupar);
  return (
    <Tarjeta className="space-y-3">
      <h3 className="font-titulo font-bold">Entró y salió por {singular}</h3>
      <Leyenda />
      {tocable && <p className="text-xs text-stone-600">Toca {agrupar === "semana" ? "una semana" : "un mes"} para ver los movimientos de ese mes.</p>}
      <ul className="space-y-1" aria-label="Tramos">
        {[...tramos].reverse().map((t) => {
          const contenido = (
            <>
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium whitespace-nowrap">{etiquetaTramo(t, agrupar)}</span>
                <Neto t={t} f={f} />
              </span>
              <span className="block h-2.5 rounded-full bg-stone-100 overflow-hidden">
                <span className="block h-full rounded-full bg-arca" style={{ width: `${largo(t.entro, max)}%` }} />
              </span>
              <span className="block h-2.5 rounded-full bg-stone-100 overflow-hidden">
                <span className="block h-full rounded-full bg-red-600" style={{ width: `${largo(t.salio, max)}%` }} />
              </span>
              <span className="monto block text-sm text-stone-600">Entró {f(t.entro)} · Salió {f(t.salio)}</span>
              <Aparte t={t} f={f} />
            </>
          );
          // solo al agrupar por mes cada fila ES un mes del detalle: se marca la elegida
          const elegido = agrupar === "mes" && mesDeTramo(t) === mesElegido;
          return (
            <li key={t.inicio} data-testid="barra-mes-cuenta">
              {tocable ? (
                <button type="button" onClick={() => alElegirMes(mesDeTramo(t))}
                  aria-pressed={agrupar === "mes" ? elegido : undefined}
                  className={`w-full min-h-[44px] text-left rounded-xl px-2 py-2 space-y-1 ${elegido ? "bg-arca/10 ring-1 ring-arca" : "active:bg-stone-100"}`}>
                  {contenido}
                </button>
              ) : (
                <div className="px-2 py-2 space-y-1">{contenido}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
}

/**
 * Día: columnas verticales (entró y salió lado a lado), de la más vieja a hoy. Tocar un día muestra sus cifras abajo
 * y lleva el detalle a su mes. Cada columna dice sus cifras a un lector de pantalla.
 */
function BarrasPorDia({ tramos, f, alElegirMes }: { tramos: TramoCuenta[]; f: Formato; alElegirMes: (mes: string) => void }) {
  const [visto, setVisto] = useState(tramos.length - 1);
  const max = maximoBarras(tramos);
  const t = tramos[Math.min(visto, tramos.length - 1)];
  return (
    <Tarjeta className="space-y-3">
      <h3 className="font-titulo font-bold">Entró y salió por día</h3>
      <Leyenda />
      <p className="text-xs text-stone-600">Toca un día para ver sus cifras y los movimientos de su mes.</p>
      <div role="group" aria-label="Días" className="flex items-end gap-0.5">
        {tramos.map((d, i) => (
          <button key={d.inicio} type="button" data-testid="barra-dia-cuenta" aria-pressed={i === visto}
            aria-label={`${etiquetaTramo(d, "dia")}: entró ${f(d.entro)}, salió ${f(d.salio)}`}
            onClick={() => { setVisto(i); alElegirMes(mesDeTramo(d)); }}
            className={`flex-1 min-w-0 flex flex-col items-center gap-1 rounded-lg pt-1 ${i === visto ? "bg-arca/10 ring-1 ring-arca" : "active:bg-stone-100"}`}>
            <span aria-hidden className="flex h-24 w-full items-end justify-center gap-px">
              <span className="w-1/3 max-w-[8px] rounded-t bg-arca" style={{ height: `${largo(d.entro, max)}%` }} />
              <span className="w-1/3 max-w-[8px] rounded-t bg-red-600" style={{ height: `${largo(d.salio, max)}%` }} />
            </span>
            <span aria-hidden className="text-xs text-stone-600 pb-1">{Number(d.inicio.slice(8, 10))}</span>
          </button>
        ))}
      </div>
      <div data-testid="dia-visto" aria-live="polite" className="rounded-xl bg-stone-50 px-3 py-2 space-y-0.5">
        <span className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">{etiquetaTramo(t, "dia")}</span>
          <Neto t={t} f={f} />
        </span>
        <span className="monto block text-sm text-stone-600">Entró {f(t.entro)} · Salió {f(t.salio)}</span>
        <Aparte t={t} f={f} />
      </div>
    </Tarjeta>
  );
}
