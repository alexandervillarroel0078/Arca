import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAviso } from "../../core/Aviso";
import { ErrorApi } from "../../core/api";
import Encabezado, { AccionFija } from "../../core/Encabezado";
import { ahoraLaPaz, hoyLaPazISO } from "../../core/formato";
import { Boton, Campo, Cargando, ErrorCaja, MensajeError, Tarjeta, Vacio, claseInput, useCarga } from "../../core/ui";
import { useSalidaProtegida } from "../../core/useSalidaProtegida";
import { nuevoUuid } from "../../core/uuid";
import { listarMiembros } from "../familia/api";
import { listarCuentas, obtenerCuenta, registrarVarios, type PersonaTipo, type TipoFilaVarios } from "./api";
import { AvisoNegativo, AvisoNota, NOMBRE_MOVIMIENTO, useManejoError } from "./componentes";
import { aMonto, formatear, formatearTexto, type Moneda } from "./montos";
import { destinosDeTraspaso, permisosDeCuenta } from "./permisos";
import {
  MAX_FILAS, TIPOS_FILA, aEnvio, diaAnterior, duplicarFila, efectoDeFila, erroresDeFila, erroresDelServidor, etiquetaFecha,
  filaNueva, hayAlgoEscrito, totales, type ErroresFila, type Fila,
} from "./varios";

const NOMBRE_PERSONA: [PersonaTipo, string][] = [["sin_identificar", "Sin identificar"], ["miembro", "Miembro"], ["otra", "Otra persona"]];

/** Color del tipo elegido: lo que entra en verde, lo que sale en rojo (nunca solo el color: también el signo). */
const COLOR_TIPO: Record<TipoFilaVarios, string> = { deposito: "text-arca", retiro: "text-red-700", traspaso: "text-stone-800" };
const SIGNO_TIPO: Record<TipoFilaVarios, string> = { deposito: "+", retiro: "−", traspaso: "−" };

/** Primer error de una fila, para mostrarlo en la línea compacta. */
const primerError = (e: ErroresFila, delServidor?: string) => delServidor ?? Object.values(e)[0];

/**
 * Varios movimientos de UNA cuenta en una sola carga (p. ej. al pasar el extracto del banco): depósitos, retiros y
 * traspasos. El servidor guarda TODOS o NINGUNO; si una fila tiene un error se marca y no se guarda nada.
 * Los ajustes por conteo se registran de a uno (dependen del saldo exacto del momento).
 *
 * Diseño: una lista compacta donde SOLO la fila que se edita está abierta (acordeón); las demás son una línea.
 * El resumen (entra, sale, saldo después) va fijo abajo junto al botón. Enter avanza al siguiente campo o fila.
 * Salir con algo escrito pide confirmación; quitar una fila se puede deshacer.
 */
export default function PaginaMovimientosVarios() {
  const id = Number(useParams().id);
  const navegar = useNavigate();
  const avisar = useAviso();
  const cuentaQ = useCarga(() => obtenerCuenta(id), [id]);
  const cuentasQ = useCarga(() => listarCuentas(false), []);
  const miembrosQ = useCarga(() => listarMiembros(), []);
  const alError = useManejoError(() => { cuentaQ.recargar(); cuentasQ.recargar(); });

  const [filas, setFilas] = useState<Fila[]>(() => [filaNueva(hoyLaPazISO())]);
  const [activa, setActiva] = useState<number | null>(() => null); // clave de la fila abierta (null = la primera al cargar)
  const [conMasDatos, setConMasDatos] = useState<Set<number>>(new Set());
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [erroresServidor, setErroresServidor] = useState<Record<number, string>>({});
  const uuid = useRef(nuevoUuid()); // reintentar el mismo envío no duplica nada
  const enfocar = useRef<number | null>(null); // fila cuyo monto recibe el foco tras abrirse

  const algoEscrito = hayAlgoEscrito(filas) && !guardado;
  const n = filas.length;
  const salida = useSalidaProtegida(
    algoEscrito,
    `Se perderá lo que escribiste: ${n === 1 ? "1 movimiento" : `${n} movimientos`} sin guardar.`,
  );

  // al abrir una fila nueva (o pedirlo): foco en su monto y que quede a la vista
  useEffect(() => {
    if (enfocar.current === null) return;
    const campo = document.getElementById(`monto-${enfocar.current}`) as HTMLInputElement | null;
    enfocar.current = null;
    campo?.focus({ preventScroll: true });
    campo?.closest("li")?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  });

  const c = cuentaQ.datos;
  if (cuentaQ.cargando && !c) return <Cargando />;
  if (!c) {
    return (
      <div className="space-y-4">
        <Encabezado titulo="Registrar varios" volverA="/cuentas" />
        <ErrorCaja mensaje={cuentaQ.error} />
      </div>
    );
  }
  if (!permisosDeCuenta(c).registrar) {
    return (
      <div className="space-y-4">
        <Encabezado titulo="Registrar varios" volverA={`/cuentas/${c.id}`} />
        <Vacio icono="🔒" texto="Solo el dueño o el encargado de esta cuenta puede registrar sus movimientos." />
      </div>
    );
  }

  const moneda = c.moneda as Moneda;
  const cripto = c.tipo === "cripto";
  const destinos = destinosDeTraspaso(c, cuentasQ.datos?.cuentas ?? []);
  const miembros = (miembrosQ.datos ?? []).filter((m) => m.activo);
  const ahora = ahoraLaPaz();
  const hoy = hoyLaPazISO();
  const errores: ErroresFila[] = filas.map((f) => erroresDeFila(f, moneda, cripto, destinos.map((d) => d.id), ahora));
  const hayErrores = errores.some((e) => Object.keys(e).length > 0);
  const t = totales(filas, cripto, aMonto(c.saldo));
  const unidad = moneda === "BS" ? "Bs" : moneda;
  const abierta = activa ?? filas[0]?.clave ?? null;

  function abrir(clave: number, conFoco = false) {
    if (conFoco) enfocar.current = clave;
    setActiva(clave);
  }
  function cambiar(i: number, cambios: Partial<Fila>) {
    setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)));
    setErroresServidor((e) => {
      if (!(i in e)) return e;
      const { [i]: _, ...resto } = e;
      return resto;
    });
  }
  function agregar() {
    if (filas.length >= MAX_FILAS) return;
    const nueva = filaNueva(hoy, filas[filas.length - 1]);
    setFilas((fs) => [...fs, nueva]);
    setErroresServidor({});
    abrir(nueva.clave, true);
  }
  function duplicar(i: number) {
    if (filas.length >= MAX_FILAS) return;
    const copia = duplicarFila(filas[i]);
    setFilas((fs) => [...fs.slice(0, i + 1), copia, ...fs.slice(i + 1)]);
    setErroresServidor({});
    abrir(copia.clave, true);
  }
  function quitar(i: number) {
    const quitada = filas[i];
    setFilas((fs) => fs.filter((f) => f.clave !== quitada.clave));
    setErroresServidor({}); // los índices del servidor ya no corresponden
    if (abierta === quitada.clave) setActiva(filas[i + 1]?.clave ?? filas[i - 1]?.clave ?? null);
    avisar(`Movimiento ${i + 1} quitado`, "info", {
      texto: "Deshacer",
      alAccionar: () => {
        setFilas((fs) => [...fs.slice(0, i), quitada, ...fs.slice(i)]);
        setActiva(quitada.clave);
      },
    });
  }
  /** Enter: del monto pasa a la nota; de la nota, a la fila siguiente (o agrega una nueva). */
  function alEnter(e: KeyboardEvent<HTMLInputElement>, i: number, campo: "monto" | "nota") {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (campo === "monto") {
      document.getElementById(`nota-${filas[i].clave}`)?.focus();
      return;
    }
    if (i < filas.length - 1) abrir(filas[i + 1].clave, true);
    else agregar();
  }

  async function guardar() {
    setIntento(true);
    setErrorServidor(null);
    if (hayErrores) {
      const i = errores.findIndex((e) => Object.keys(e).length > 0);
      const e = errores[i];
      if (e.hora || e.persona || e.comision) setConMasDatos((s) => new Set(s).add(filas[i].clave));
      abrir(filas[i].clave);
      setTimeout(() => document.querySelector('[data-abierta="si"]')?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 0);
      return;
    }
    setOcupado(true);
    try {
      const r = await registrarVarios(c!.id, filas.map((f) => aEnvio(f, cripto)), uuid.current);
      const cuantos = r.movimientos.length;
      const hecho = cuantos === 1 ? "1 movimiento registrado" : `${cuantos} movimientos registrados`;
      if (r.deja_saldo_negativo) avisar(`${hecho}. La cuenta quedó en negativo (${formatearTexto(r.saldo, moneda)}); puedes revisarlo con un ajuste por conteo.`, "info");
      else avisar(hecho);
      setGuardado(true);
      navegar(`/cuentas/${c!.id}`, { replace: true });
    } catch (e) {
      const porFila = e instanceof ErrorApi && e.estado === 422 ? erroresDelServidor(e.detalle) : null;
      if (porFila) {
        setErroresServidor(porFila);
        setErrorServidor((e as Error).message);
        const primera = filas[Number(Object.keys(porFila)[0])];
        if (primera) abrir(primera.clave);
        setTimeout(() => document.querySelector('[data-error-servidor="si"]')?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 0);
      } else {
        setErrorServidor((e as Error).message);
        alError(e);
      }
      setOcupado(false);
    }
  }

  const negativo = t.saldoFinal !== null && t.saldoFinal < 0n;

  return (
    <div className="space-y-4">
      <Encabezado titulo="Registrar varios" volverA={`/cuentas/${c.id}`} antesDeVolver={salida.antesDeVolver} />
      <p className="text-sm text-stone-600">
        <strong>{c.nombre}</strong> · saldo {formatearTexto(c.saldo, moneda)}. Se guardan todos juntos o ninguno.
      </p>

      <ol className="space-y-2" aria-label="Movimientos a registrar">
        {filas.map((f, i) => {
          const e = intento ? errores[i] : {};
          const delServidor = erroresServidor[i];
          const conError = !!primerError(e, delServidor);
          const estaAbierta = f.clave === abierta;
          return (
            <li key={f.clave} data-testid="fila-varios" data-error-servidor={delServidor ? "si" : undefined} data-abierta={estaAbierta ? "si" : undefined}>
              {estaAbierta ? (
                <FilaAbierta
                  f={f} i={i} e={e} delServidor={delServidor} unidad={unidad} cripto={cripto} hoy={hoy}
                  destinos={destinos} miembros={miembros} masDatos={conMasDatos.has(f.clave)}
                  puedeQuitar={filas.length > 1} puedeDuplicar={filas.length < MAX_FILAS}
                  alCambiar={(cambios) => cambiar(i, cambios)} alQuitar={() => quitar(i)} alDuplicar={() => duplicar(i)}
                  alMasDatos={() => setConMasDatos((s) => { const x = new Set(s); if (x.has(f.clave)) x.delete(f.clave); else x.add(f.clave); return x; })}
                  alEnter={(ev, campo) => alEnter(ev, i, campo)}
                />
              ) : (
                <FilaCompacta f={f} i={i} error={conError ? primerError(e, delServidor) : undefined} cripto={cripto} moneda={moneda} hoy={hoy}
                  destino={destinos.find((d) => d.id === f.destinoId)?.nombre} alAbrir={() => abrir(f.clave, true)} />
              )}
            </li>
          );
        })}
      </ol>

      {filas.length < MAX_FILAS ? (
        <Boton variante="suave" onClick={agregar}>+ Agregar movimiento</Boton>
      ) : (
        <p className="text-sm text-stone-600">Máximo {MAX_FILAS} movimientos por carga.</p>
      )}

      <AvisoNota id="aviso-nota-varios" />
      {negativo && <AvisoNegativo texto="Con estos movimientos la cuenta quedará en negativo. Se puede registrar igual." />}
      <ErrorCaja mensaje={errorServidor} />

      <AccionFija>
        <div className="space-y-1.5">
          {/* el resumen siempre a la vista mientras se carga (para ir comparando con el extracto) */}
          <div data-testid="resumen-varios" aria-live="polite"
            className="flex flex-wrap items-baseline justify-center gap-x-2 rounded-xl bg-white/95 px-3 py-1 text-sm shadow-sm border border-stone-200">
            <span className="monto font-semibold text-arca whitespace-nowrap"><span className="sr-only">Entra </span>+{formatear(t.entra, moneda)}</span>
            <span className="monto font-semibold text-red-700 whitespace-nowrap"><span className="sr-only">Sale </span>−{formatear(t.sale, moneda)}</span>
            {t.saldoFinal !== null && (
              <span className="whitespace-nowrap text-stone-600">
                · Queda<span className="sr-only"> (saldo después)</span>{" "}
                <strong data-testid="saldo-despues" className={`monto ${negativo ? "text-red-700" : "text-stone-900"}`}>
                  {negativo && <span aria-hidden>⚠ </span>}{formatear(t.saldoFinal, moneda)}
                </strong>
              </span>
            )}
          </div>
          <Boton onClick={guardar} disabled={ocupado}>
            {ocupado ? "Guardando..." : n === 1 ? "Guardar 1 movimiento" : `Guardar ${n} movimientos`}
          </Boton>
        </div>
      </AccionFija>
      {salida.dialogo}
    </div>
  );
}

/** Una fila ya cargada, en una línea: estado, tipo, monto con signo, fecha y nota. Tocarla la abre. */
function FilaCompacta({ f, i, error, cripto, moneda, hoy, destino, alAbrir }: {
  f: Fila; i: number; error?: string; cripto: boolean; moneda: Moneda; hoy: string; destino?: string; alAbrir: () => void;
}) {
  const efecto = efectoDeFila(f, cripto);
  const monto = efecto === null ? "Sin monto" : `${SIGNO_TIPO[f.tipo]}${formatear(efecto < 0n ? -efecto : efecto, moneda)}`;
  const fecha = etiquetaFecha(f.fecha, hoy);
  const detalle = [f.tipo === "traspaso" && destino ? `a ${destino}` : null, f.nota.trim() || null].filter(Boolean).join(" · ");
  const icono = error ? "⚠" : efecto === null ? "○" : "✓";
  return (
    <button type="button" onClick={alAbrir}
      aria-label={`Movimiento ${i + 1}: ${NOMBRE_MOVIMIENTO[f.tipo]} ${monto}, ${fecha}${detalle ? `, ${detalle}` : ""}${error ? `. Error: ${error}` : ""}. Editar`}
      className={`w-full min-h-[52px] text-left rounded-tarjeta border bg-white px-3 py-2 active:bg-stone-100 ${error ? "border-red-300 bg-red-50/40" : "border-stone-200"}`}>
      <span aria-hidden className="flex items-center gap-2 text-sm">
        <span className={`w-4 text-center ${error ? "text-red-700" : efecto === null ? "text-stone-400" : "text-arca"}`}>{icono}</span>
        <span className="font-semibold text-stone-700 whitespace-nowrap">{NOMBRE_MOVIMIENTO[f.tipo]}</span>
        <span className={`monto font-semibold whitespace-nowrap ${efecto === null ? "text-stone-500" : COLOR_TIPO[f.tipo]}`}>{monto}</span>
        <span className="text-stone-600 whitespace-nowrap">{fecha}</span>
        {/* truncado A PROPOSITO (la prueba visual lo acepta solo con esta marca); completo al abrir la fila */}
        <span className="min-w-0 flex-1 truncate text-stone-600" data-truncado="a-proposito">{detalle}</span>
        <span className="text-stone-400">›</span>
      </span>
      {error && <span className="block pl-6 text-sm font-medium text-red-700">{error}</span>}
    </button>
  );
}

/** La fila que se está editando: tipo, monto con signo, fecha con atajos, nota y "más datos". */
function FilaAbierta({
  f, i, e, delServidor, unidad, cripto, hoy, destinos, miembros, masDatos, puedeQuitar, puedeDuplicar,
  alCambiar, alQuitar, alDuplicar, alMasDatos, alEnter,
}: {
  f: Fila; i: number; e: ErroresFila; delServidor?: string; unidad: string; cripto: boolean; hoy: string;
  destinos: { id: number; nombre: string }[]; miembros: { usuario_id: number; nombre: string }[];
  masDatos: boolean; puedeQuitar: boolean; puedeDuplicar: boolean;
  alCambiar: (c: Partial<Fila>) => void; alQuitar: () => void; alDuplicar: () => void; alMasDatos: () => void;
  alEnter: (e: KeyboardEvent<HTMLInputElement>, campo: "monto" | "nota") => void;
}) {
  const ayer = diaAnterior(hoy);
  const atajo = (fecha: string, texto: string) => (
    <button type="button" aria-pressed={f.fecha === fecha} onClick={() => alCambiar({ fecha })}
      className={`min-h-[44px] px-3 rounded-xl text-sm font-semibold border-[1.5px] ${f.fecha === fecha ? "border-arca bg-arca-claro text-arca" : "border-stone-300 bg-white text-stone-700"}`}>
      {texto}
    </button>
  );
  return (
    <Tarjeta className={`space-y-3 ${delServidor ? "!border-red-300 !bg-red-50/40" : "!border-arca/40"}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-stone-700">Movimiento {i + 1}</h2>
        <div className="flex items-center">
          {puedeDuplicar && (
            <button type="button" onClick={alDuplicar} aria-label={`Duplicar movimiento ${i + 1}`} className="min-h-[44px] px-3 text-sm font-semibold text-arca">
              Duplicar
            </button>
          )}
          {puedeQuitar && (
            <button type="button" onClick={alQuitar} aria-label={`Quitar movimiento ${i + 1}`} className="min-h-[44px] px-3 text-sm font-semibold text-red-700">
              Quitar
            </button>
          )}
        </div>
      </div>

      <div role="radiogroup" aria-label={`Tipo del movimiento ${i + 1}`} className="grid grid-cols-3 gap-1 bg-stone-200 rounded-xl p-1">
        {TIPOS_FILA.map((tipo: TipoFilaVarios) => (
          <button key={tipo} type="button" role="radio" aria-checked={f.tipo === tipo} onClick={() => alCambiar({ tipo })}
            className={`min-h-[44px] rounded-lg text-sm font-semibold ${f.tipo === tipo ? `bg-white shadow-sm ${COLOR_TIPO[tipo]}` : "text-stone-700"}`}>
            {NOMBRE_MOVIMIENTO[tipo]}
          </button>
        ))}
      </div>

      <Campo etiqueta={`Monto (${unidad})`} error={e.monto}>
        <div className="relative">
          <span aria-hidden className={`absolute left-3 top-1/2 -translate-y-1/2 text-lg font-bold ${COLOR_TIPO[f.tipo]}`}>{SIGNO_TIPO[f.tipo]}</span>
          <input id={`monto-${f.clave}`} className={`${claseInput} !pl-8`} inputMode="decimal" enterKeyHint="next" autoComplete="off" placeholder="0.00"
            value={f.monto} aria-label={`Monto del movimiento ${i + 1}`} onKeyDown={(ev) => alEnter(ev, "monto")}
            onChange={(ev) => alCambiar({ monto: ev.target.value })} />
        </div>
      </Campo>

      {f.tipo === "traspaso" && (
        destinos.length === 0 ? (
          <p className="text-sm text-stone-600" data-testid="sin-destinos">No tienes otra cuenta en {unidad} donde puedas registrar.</p>
        ) : (
          <Campo etiqueta="Hacia" error={e.destino}>
            <select className={claseInput} value={f.destinoId ?? ""} aria-label={`Destino del movimiento ${i + 1}`}
              onChange={(ev) => alCambiar({ destinoId: ev.target.value ? Number(ev.target.value) : null })}>
              <option value="">Elige la cuenta de destino</option>
              {destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
            </select>
          </Campo>
        )
      )}

      {/* no va en <Campo> (un <label>): con varios botones dentro, tocar el texto activaría el primero */}
      <div>
        <p className="text-sm font-semibold text-stone-600 mb-1.5" aria-hidden>Fecha</p>
        <div className="grid grid-cols-[auto_auto_1fr] gap-2" role="group" aria-label={`Fecha del movimiento ${i + 1}`}>
          {atajo(hoy, "Hoy")}
          {atajo(ayer, "Ayer")}
          <input className={claseInput} type="date" max={hoy} value={f.fecha} aria-label={`Otra fecha del movimiento ${i + 1}`}
            onChange={(ev) => alCambiar({ fecha: ev.target.value })} />
        </div>
        <MensajeError mensaje={e.fecha} />
      </div>

      <Campo etiqueta="Nota (opcional)">
        <input id={`nota-${f.clave}`} className={claseInput} maxLength={500} autoComplete="off" enterKeyHint="next" value={f.nota}
          aria-label={`Nota del movimiento ${i + 1}`} onKeyDown={(ev) => alEnter(ev, "nota")} onChange={(ev) => alCambiar({ nota: ev.target.value })} />
      </Campo>

      <button type="button" aria-expanded={masDatos} onClick={alMasDatos} className="min-h-[44px] text-sm font-semibold text-arca">
        {masDatos ? "Menos datos ▴" : `Más datos (hora${cripto && f.tipo === "retiro" ? ", comisión" : ""}, persona${f.personaTipo !== "sin_identificar" ? " elegida" : ""}) ▾`}
      </button>

      {masDatos && (
        <div className="space-y-3">
          <Campo etiqueta="Hora (opcional)" error={e.hora}>
            <input className={claseInput} type="time" value={f.hora} aria-label={`Hora del movimiento ${i + 1}`}
              onChange={(ev) => alCambiar({ hora: ev.target.value })} />
          </Campo>
          {f.tipo === "retiro" && cripto && (
            <Campo etiqueta={`Comisión de red (opcional, ${unidad})`} error={e.comision}>
              <input className={claseInput} inputMode="decimal" autoComplete="off" placeholder="0" value={f.comision}
                onChange={(ev) => alCambiar({ comision: ev.target.value })} />
            </Campo>
          )}
          <Campo etiqueta="Persona" error={e.persona}>
            <select className={claseInput} value={f.personaTipo} aria-label={`Persona del movimiento ${i + 1}`}
              onChange={(ev) => alCambiar({ personaTipo: ev.target.value as PersonaTipo, miembroId: null, otra: "" })}>
              {NOMBRE_PERSONA.map(([v, txt]) => <option key={v} value={v}>{txt}</option>)}
            </select>
          </Campo>
          {f.personaTipo === "miembro" && (
            <select className={claseInput} value={f.miembroId ?? ""} aria-label={`Miembro del movimiento ${i + 1}`}
              onChange={(ev) => alCambiar({ miembroId: ev.target.value ? Number(ev.target.value) : null })}>
              <option value="">Elige a la persona</option>
              {miembros.map((m) => <option key={m.usuario_id} value={m.usuario_id}>{m.nombre}</option>)}
            </select>
          )}
          {f.personaTipo === "otra" && (
            <input className={claseInput} maxLength={80} autoComplete="off" placeholder="Nombre" value={f.otra}
              aria-label={`Nombre de la otra persona del movimiento ${i + 1}`} onChange={(ev) => alCambiar({ otra: ev.target.value })} />
          )}
        </div>
      )}

      {delServidor && <p role="alert" className="text-sm font-medium text-red-700">{delServidor}</p>}
    </Tarjeta>
  );
}
