import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAviso } from "../../core/Aviso";
import { ErrorApi } from "../../core/api";
import Encabezado, { AccionFija } from "../../core/Encabezado";
import { ahoraLaPaz, hoyLaPazISO } from "../../core/formato";
import { Boton, Campo, Cargando, ErrorCaja, Tarjeta, Vacio, claseInput, useCarga } from "../../core/ui";
import { nuevoUuid } from "../../core/uuid";
import { listarMiembros } from "../familia/api";
import { listarCuentas, obtenerCuenta, registrarVarios, type PersonaTipo, type TipoFilaVarios } from "./api";
import { AvisoNegativo, AvisoNota, NOMBRE_MOVIMIENTO, useManejoError } from "./componentes";
import { aMonto, formatear, formatearTexto, type Moneda } from "./montos";
import { destinosDeTraspaso, permisosDeCuenta } from "./permisos";
import {
  MAX_FILAS, TIPOS_FILA, aEnvio, erroresDeFila, erroresDelServidor, filaNueva, totales, type ErroresFila, type Fila,
} from "./varios";

const NOMBRE_PERSONA: [PersonaTipo, string][] = [["sin_identificar", "Sin identificar"], ["miembro", "Miembro"], ["otra", "Otra persona"]];

/**
 * Varios movimientos de UNA cuenta en una sola carga (p. ej. al pasar el extracto del banco): depósitos, retiros y
 * traspasos. El servidor guarda TODOS o NINGUNO; si una fila tiene un error se marca y no se guarda nada.
 * Los ajustes por conteo se registran de a uno (dependen del saldo exacto del momento).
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
  const [abiertas, setAbiertas] = useState<Set<number>>(new Set());
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [erroresServidor, setErroresServidor] = useState<Record<number, string>>({});
  const uuid = useRef(nuevoUuid()); // reintentar el mismo envío no duplica nada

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
  const errores: ErroresFila[] = filas.map((f) => erroresDeFila(f, moneda, cripto, destinos.map((d) => d.id), ahora));
  const hayErrores = errores.some((e) => Object.keys(e).length > 0);
  const t = totales(filas, cripto, aMonto(c.saldo));
  const unidad = moneda === "BS" ? "Bs" : moneda;

  function cambiar(i: number, cambios: Partial<Fila>) {
    setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)));
    setErroresServidor((e) => {
      if (!(i in e)) return e;
      const { [i]: _, ...resto } = e;
      return resto;
    });
  }
  function agregar() {
    setFilas((fs) => (fs.length >= MAX_FILAS ? fs : [...fs, filaNueva(hoyLaPazISO(), fs[fs.length - 1])]));
    setErroresServidor({});
  }
  function quitar(i: number) {
    setFilas((fs) => fs.filter((_, j) => j !== i));
    setErroresServidor({}); // los índices del servidor ya no corresponden
  }
  const alternar = (clave: number) =>
    setAbiertas((s) => { const n = new Set(s); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });

  async function guardar() {
    setIntento(true);
    setErrorServidor(null);
    if (hayErrores) {
      // abre las filas cuyo error está en "más datos" para que se vea
      setAbiertas((s) => {
        const n = new Set(s);
        filas.forEach((f, i) => { const e = errores[i]; if (e.fecha || e.hora || e.persona || e.comision) n.add(f.clave); });
        return n;
      });
      setTimeout(() => document.querySelector('[role="alert"]')?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 0);
      return;
    }
    setOcupado(true);
    try {
      const r = await registrarVarios(c!.id, filas.map((f) => aEnvio(f, cripto)), uuid.current);
      const n = r.movimientos.length;
      const hecho = n === 1 ? "1 movimiento registrado" : `${n} movimientos registrados`;
      if (r.deja_saldo_negativo) avisar(`${hecho}. La cuenta quedó en negativo (${formatearTexto(r.saldo, moneda)}); puedes revisarlo con un ajuste por conteo.`, "info");
      else avisar(hecho);
      navegar(`/cuentas/${c!.id}`, { replace: true });
    } catch (e) {
      const porFila = e instanceof ErrorApi && e.estado === 422 ? erroresDelServidor(e.detalle) : null;
      if (porFila) {
        setErroresServidor(porFila);
        setErrorServidor((e as Error).message);
        setTimeout(() => document.querySelector('[data-error-servidor="si"]')?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 0);
      } else {
        setErrorServidor((e as Error).message);
        alError(e);
      }
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-4">
      <Encabezado titulo="Registrar varios" volverA={`/cuentas/${c.id}`} />
      <p className="text-sm text-stone-600">
        <strong>{c.nombre}</strong> · saldo {formatearTexto(c.saldo, moneda)}. Se guardan todos juntos o ninguno.
      </p>

      <ol className="space-y-3" aria-label="Movimientos a registrar">
        {filas.map((f, i) => {
          const e = intento ? errores[i] : {};
          const delServidor = erroresServidor[i];
          const abierta = abiertas.has(f.clave);
          return (
            <li key={f.clave} data-testid="fila-varios" data-error-servidor={delServidor ? "si" : undefined}>
              <Tarjeta className={`space-y-3 ${delServidor ? "!border-red-300 !bg-red-50/40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold text-stone-700">Movimiento {i + 1}</h2>
                  {filas.length > 1 && (
                    <button type="button" onClick={() => quitar(i)} aria-label={`Quitar movimiento ${i + 1}`} className="min-h-[44px] px-3 text-sm font-semibold text-red-700">
                      Quitar
                    </button>
                  )}
                </div>

                <div role="radiogroup" aria-label={`Tipo del movimiento ${i + 1}`} className="grid grid-cols-3 gap-1 bg-stone-200 rounded-xl p-1">
                  {TIPOS_FILA.map((tipo: TipoFilaVarios) => (
                    <button
                      key={tipo}
                      type="button"
                      role="radio"
                      aria-checked={f.tipo === tipo}
                      onClick={() => cambiar(i, { tipo })}
                      className={`min-h-[44px] rounded-lg text-sm font-semibold ${f.tipo === tipo ? "bg-white text-arca shadow-sm" : "text-stone-700"}`}
                    >
                      {NOMBRE_MOVIMIENTO[tipo]}
                    </button>
                  ))}
                </div>

                <Campo etiqueta={`Monto (${unidad})`} error={e.monto}>
                  <input className={claseInput} inputMode="decimal" autoComplete="off" placeholder="0.00" value={f.monto}
                    aria-label={`Monto del movimiento ${i + 1}`} onChange={(ev) => cambiar(i, { monto: ev.target.value })} />
                </Campo>

                {f.tipo === "traspaso" && (
                  destinos.length === 0 ? (
                    <p className="text-sm text-stone-600" data-testid="sin-destinos">No tienes otra cuenta en {unidad} donde puedas registrar.</p>
                  ) : (
                    <Campo etiqueta="Hacia" error={e.destino}>
                      <select className={claseInput} value={f.destinoId ?? ""} aria-label={`Destino del movimiento ${i + 1}`}
                        onChange={(ev) => cambiar(i, { destinoId: ev.target.value ? Number(ev.target.value) : null })}>
                        <option value="">Elige la cuenta de destino</option>
                        {destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                      </select>
                    </Campo>
                  )
                )}

                <Campo etiqueta="Nota (opcional)">
                  <input className={claseInput} maxLength={500} autoComplete="off" value={f.nota}
                    aria-label={`Nota del movimiento ${i + 1}`} onChange={(ev) => cambiar(i, { nota: ev.target.value })} />
                </Campo>

                <button type="button" aria-expanded={abierta} onClick={() => alternar(f.clave)} className="min-h-[44px] text-sm font-semibold text-arca">
                  {abierta ? "Menos datos ▴" : `Más datos (fecha ${f.fecha === hoyLaPazISO() ? "hoy" : f.fecha}${f.personaTipo !== "sin_identificar" ? ", persona" : ""}) ▾`}
                </button>

                {abierta && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Campo etiqueta="Fecha" error={e.fecha}>
                        <input className={claseInput} type="date" max={hoyLaPazISO()} value={f.fecha} aria-label={`Fecha del movimiento ${i + 1}`}
                          onChange={(ev) => cambiar(i, { fecha: ev.target.value })} />
                      </Campo>
                      <Campo etiqueta="Hora (opcional)" error={e.hora}>
                        <input className={claseInput} type="time" value={f.hora} aria-label={`Hora del movimiento ${i + 1}`}
                          onChange={(ev) => cambiar(i, { hora: ev.target.value })} />
                      </Campo>
                    </div>
                    {f.tipo === "retiro" && cripto && (
                      <Campo etiqueta={`Comisión de red (opcional, ${unidad})`} error={e.comision}>
                        <input className={claseInput} inputMode="decimal" autoComplete="off" placeholder="0" value={f.comision}
                          onChange={(ev) => cambiar(i, { comision: ev.target.value })} />
                      </Campo>
                    )}
                    <Campo etiqueta="Persona" error={e.persona}>
                      <select className={claseInput} value={f.personaTipo} aria-label={`Persona del movimiento ${i + 1}`}
                        onChange={(ev) => cambiar(i, { personaTipo: ev.target.value as PersonaTipo, miembroId: null, otra: "" })}>
                        {NOMBRE_PERSONA.map(([v, txt]) => <option key={v} value={v}>{txt}</option>)}
                      </select>
                    </Campo>
                    {f.personaTipo === "miembro" && (
                      <select className={claseInput} value={f.miembroId ?? ""} aria-label={`Miembro del movimiento ${i + 1}`}
                        onChange={(ev) => cambiar(i, { miembroId: ev.target.value ? Number(ev.target.value) : null })}>
                        <option value="">Elige a la persona</option>
                        {miembros.map((m) => <option key={m.usuario_id} value={m.usuario_id}>{m.nombre}</option>)}
                      </select>
                    )}
                    {f.personaTipo === "otra" && (
                      <input className={claseInput} maxLength={80} autoComplete="off" placeholder="Nombre" value={f.otra}
                        aria-label={`Nombre de la otra persona del movimiento ${i + 1}`} onChange={(ev) => cambiar(i, { otra: ev.target.value })} />
                    )}
                  </div>
                )}

                {delServidor && <p role="alert" className="text-sm font-medium text-red-700">{delServidor}</p>}
              </Tarjeta>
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

      <Tarjeta className="space-y-1 text-sm" >
        <div data-testid="resumen-varios" className="space-y-1">
          <p className="flex justify-between"><span>Entra</span><strong className="text-arca">{formatear(t.entra, moneda)}</strong></p>
          <p className="flex justify-between"><span>Sale</span><strong className="text-red-700">{formatear(t.sale, moneda)}</strong></p>
          {t.saldoFinal !== null && (
            <p className="flex justify-between border-t border-stone-100 pt-1">
              <span>Saldo después</span><strong data-testid="saldo-despues">{formatear(t.saldoFinal, moneda)}</strong>
            </p>
          )}
        </div>
      </Tarjeta>
      {t.saldoFinal !== null && t.saldoFinal < 0n && <AvisoNegativo texto="Con estos movimientos la cuenta quedará en negativo. Se puede registrar igual." />}

      <ErrorCaja mensaje={errorServidor} />
      <AccionFija>
        <Boton onClick={guardar} disabled={ocupado}>
          {ocupado ? "Guardando..." : filas.length === 1 ? "Guardar 1 movimiento" : `Guardar ${filas.length} movimientos`}
        </Boton>
      </AccionFija>
    </div>
  );
}
