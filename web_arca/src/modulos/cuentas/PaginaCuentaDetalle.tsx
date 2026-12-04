import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAviso } from "../../core/Aviso";
import { ChipFiltro, ChipInterruptor } from "../../core/ChipFiltro";
import { ErrorApi } from "../../core/api";
import Encabezado, { AccionFija } from "../../core/Encabezado";
import HojaOpciones from "../../core/HojaOpciones";
import MenuFila, { type AccionMenu } from "../../core/MenuFila";
import { hoyLaPazISO, mesActual, mesDesplazado, nombreMes } from "../../core/formato";
import { useAnular } from "../../core/useAnular";
import { Boton, Cargando, ErrorCaja, Tarjeta, Vacio, claseBotonPrimario, useCarga } from "../../core/ui";
import DialogoHistorial, { type PedidoHistorial } from "../historial/DialogoHistorial";
import {
  anularCuenta, anularMovimientoCuenta, cambiarFechaMovimientoCuenta, listarMovimientosCuentas, obtenerCuenta, reactivarCuenta,
  reactivarMovimientoCuenta, type MovimientoCuenta,
} from "./api";
import { AvisoNegativo, CabeceraMovimientos, FilaMovimiento, NOMBRE_MOVIMIENTO, Saldo, descripcionCuenta, useManejoError } from "./componentes";
import DialogoFecha, { type PedidoFecha } from "./DialogoFecha";
import GraficasCuenta from "./GraficasCuenta";
import { formatear, formatearTexto } from "./montos";
import { permisosDeCuenta, puedeAnularMovimiento } from "./permisos";
import { agruparPorDia, filtrarPorPersona, limitesDeMes, personasDe, resumenMes, tituloDia } from "./resumen";

/** Detalle de una cuenta: saldo, lo que entró y salió en el mes, filtro por persona y los movimientos del mes. */
export default function PaginaCuentaDetalle() {
  const id = Number(useParams().id);
  const [mes, setMes] = useState(mesActual());
  const [persona, setPersona] = useState("");
  const [hoja, setHoja] = useState(false);
  const [verAnulados, setVerAnulados] = useState(false);
  const [historial, setHistorial] = useState<PedidoHistorial | null>(null);
  const [pedidoFecha, setPedidoFecha] = useState<PedidoFecha | null>(null);
  const [verGraficas, setVerGraficas] = useState(false);
  const [version, setVersion] = useState(0); // cambia al recargar: las gráficas se vuelven a pedir
  const avisar = useAviso();
  const navegar = useNavigate();

  const cuenta = useCarga(() => obtenerCuenta(id), [id]);
  const { desde, hasta } = limitesDeMes(mes);
  const movs = useCarga(() => listarMovimientosCuentas({ cuenta: id, desde, hasta, verAnulados: true, limite: 500 }), [id, mes]);
  // el servidor manda: tras cualquier acción (o rechazo) se vuelve a pedir todo
  const recargar = () => { cuenta.recargar(); movs.recargar(); setVersion((v) => v + 1); };
  const alError = useManejoError(recargar);
  const anular = useAnular(recargar);

  const lista = movs.datos ?? [];
  const personas = useMemo(() => personasDe(lista), [lista]);
  const visibles = filtrarPorPersona(lista, persona).filter((m) => verAnulados || !m.anulado);
  const resumen = useMemo(() => resumenMes(filtrarPorPersona(lista, persona)), [lista, persona]);

  if (!Number.isFinite(id)) return <Vacio texto="Cuenta no encontrada." />;
  const c = cuenta.datos;
  if (cuenta.error && !c) {
    return (
      <div className="space-y-4">
        <Encabezado titulo="Cuenta" volverA="/cuentas" />
        <ErrorCaja mensaje={cuenta.error} />
      </div>
    );
  }
  if (!c) return <Cargando />;
  const permisos = permisosDeCuenta(c);
  const hoy = hoyLaPazISO();
  const textoPersona = personas.find((p) => p.valor === persona)?.texto ?? "Todas las personas";

  const pedirAnularMovimiento = (m: MovimientoCuenta) =>
    anular.pedirAnular({
      titulo: "Anular movimiento",
      detalle: `${NOMBRE_MOVIMIENTO[m.tipo]} · ${formatearTexto(m.monto, m.moneda)}`,
      advertencia: m.tipo === "traspaso" ? "Se anula el traspaso completo: el dinero vuelve a la cuenta de origen." : undefined,
      anular: (motivo) => anularMovimientoCuenta(m, motivo).catch((e) => { alError(e); throw e; }),
      reactivar: () => reactivarMovimientoCuenta(m),
    });
  const pedirCambiarFecha = (m: MovimientoCuenta) =>
    setPedidoFecha({
      detalle: `${NOMBRE_MOVIMIENTO[m.tipo]} · ${formatearTexto(m.monto, m.moneda)}`,
      fecha: m.fecha,
      hora: m.hora,
      ejecutar: async (fecha, hora) => {
        try {
          await cambiarFechaMovimientoCuenta(m, fecha, hora);
        } catch (e) {
          alError(e);
          // 403/404/409: la pantalla ya se refrescó con los datos del servidor; el diálogo (con la versión vieja) se cierra
          if (e instanceof ErrorApi && [403, 404, 409].includes(e.estado)) return;
          throw e; // 422 u otro: se muestra en el diálogo y se puede corregir
        }
        avisar("Fecha y hora cambiadas");
        recargar();
      },
    });
  const accionesCuenta: AccionMenu[] = [
    { texto: "Historial", alAccionar: () => setHistorial({ entidad: "cuenta", id: c.id, titulo: c.nombre }) },
    ...(permisos.editar ? [{ texto: "Editar", alAccionar: () => navegar(`/cuentas/${c.id}/editar`) }] : []),
    ...(permisos.editar && !c.anulado
      ? [{
          texto: "Anular cuenta",
          peligro: true,
          alAccionar: () => anular.pedirAnular({
            titulo: "Anular cuenta",
            detalle: c.nombre,
            advertencia: "La cuenta deja de sumar en los totales. Sus movimientos se conservan y puedes reactivarla.",
            anular: (motivo) => anularCuenta(c, motivo).catch((e) => { alError(e); throw e; }),
            reactivar: () => reactivarCuenta(c),
          }),
        }]
      : []),
  ];
  const reactivarMovimiento = async (m: MovimientoCuenta) => {
    try {
      await reactivarMovimientoCuenta(m);
    } catch (e) {
      alError(e);
      return;
    }
    recargar();
  };

  return (
    <div className="space-y-4">
      <Encabezado titulo={c.nombre} volverA="/cuentas" />
      <Tarjeta className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm text-stone-600 pt-2.5">{descripcionCuenta(c)}{c.anulado && " · Anulada"}</p>
          {/* Historial, Editar y Anular van en un menú: la tarjeta queda limpia y anular no se toca sin querer */}
          <div className="-mr-2 shrink-0"><MenuFila etiqueta="Opciones de la cuenta" acciones={accionesCuenta} /></div>
        </div>
        <p className="text-sm font-semibold text-stone-600">Saldo</p>
        <Saldo texto={c.saldo} moneda={c.moneda} grande avisar />
        {c.saldo_negativo && <AvisoNegativo />}
        <p className="text-xs text-stone-600">
          Dueño: {c.usuario_nombre}{c.encargado_nombre ? ` · Encargado: ${c.encargado_nombre}` : ""}
        </p>
        {c.anulado && permisos.editar && (
          <Boton variante="suave" className="!min-h-[44px]" onClick={() => reactivarCuenta(c).then(recargar).catch(alError)}>Reactivar cuenta</Boton>
        )}
      </Tarjeta>

      <div className="flex items-center justify-between gap-2" role="group" aria-label="Mes">
        <button type="button" aria-label="Mes anterior" onClick={() => setMes(mesDesplazado(mes, -1))} className="min-h-[44px] min-w-[44px] text-2xl text-arca">‹</button>
        <h2 className="font-titulo text-lg font-bold" data-testid="mes-cuenta">{nombreMes(mes)}</h2>
        <button type="button" aria-label="Mes siguiente" disabled={mes >= mesActual()} onClick={() => setMes(mesDesplazado(mes, 1))} className="min-h-[44px] min-w-[44px] text-2xl text-arca disabled:opacity-30">›</button>
      </div>

      {/* una fila por cifra a todo el ancho: un monto grande entra en una sola línea */}
      <Tarjeta className="space-y-1">
        <FilaCifra etiqueta="Entró" valor={formatear(resumen.entro, c.moneda)} testid="entro" color="text-arca" />
        <FilaCifra etiqueta="Salió" valor={formatear(resumen.salio, c.moneda)} testid="salio" color="text-red-700" />
        {(resumen.traspasos !== 0n || resumen.ajustes !== 0n) && (
          <div data-testid="aparte" className="border-t border-stone-100 pt-2 mt-1 space-y-1">
            <p className="text-xs text-stone-600">Aparte: no suman a Entró ni Salió</p>
            {resumen.traspasos !== 0n && <FilaCifra etiqueta="Traspasos" valor={formatear(resumen.traspasos, c.moneda)} chico />}
            {resumen.ajustes !== 0n && <FilaCifra etiqueta="Ajustes por conteo" valor={formatear(resumen.ajustes, c.moneda)} chico />}
          </div>
        )}
      </Tarjeta>

      <button type="button" aria-expanded={verGraficas} onClick={() => setVerGraficas((v) => !v)}
        className="w-full min-h-[44px] rounded-xl border-[1.5px] border-stone-300 bg-white text-sm font-semibold text-arca active:bg-stone-100">
        {verGraficas ? "Ocultar gráficas ▴" : "Ver gráficas ▾"}
      </button>
      {verGraficas && <GraficasCuenta cuenta={c} mesElegido={mes} alElegirMes={setMes} version={version} />}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtros">
        <ChipFiltro etiqueta="Persona" texto={textoPersona} activo={!!persona} alAbrir={() => setHoja(true)} />
        <ChipInterruptor etiqueta="Ver anulados" activo={verAnulados} alCambiar={setVerAnulados} />
      </div>

      <ErrorCaja mensaje={movs.error} />
      {movs.cargando && !movs.datos && <Cargando />}
      {movs.datos && visibles.length === 0 && (
        <Vacio icono="🧾" texto={`No hay movimientos en ${nombreMes(mes).toLowerCase()}${persona ? " con esta persona" : ""}.`} />
      )}
      {visibles.length > 0 && (
        // agrupados por día (como un extracto): cada día con su título y lo que cambió el saldo ese día
        <Tarjeta className="!py-0">
          <CabeceraMovimientos conMenu />
          <div data-testid="movimientos-del-mes" role="region" aria-label="Movimientos del mes">
            {agruparPorDia(visibles).map((g) => {
              const titulo = tituloDia(g.fecha, hoy);
              return (
                <section key={g.fecha} data-testid="dia-movimientos" aria-label={titulo}>
                  <h3 className="-mx-4 px-4 py-1.5 flex items-baseline justify-between gap-2 bg-stone-50 border-y border-stone-100 text-xs font-semibold text-stone-600">
                    <span>{titulo}</span>
                    {g.neto !== null && (
                      <span data-testid="neto-dia" className={`monto whitespace-nowrap ${g.neto < 0n ? "text-red-700" : g.neto > 0n ? "text-arca" : ""}`}>
                        <span className="font-normal text-stone-500">Neto </span>{g.neto > 0n ? "+" : ""}{formatear(g.neto, c.moneda)}
                      </span>
                    )}
                  </h3>
                  <ul className="divide-y divide-stone-100" aria-label={`Movimientos de ${titulo.toLowerCase()}`}>
                    {g.movimientos.map((m) => (
                      <FilaMovimiento
                        key={m.id}
                        m={m}
                        cuentaRef={c.id}
                        alHistorial={(x) => setHistorial({ entidad: "cuenta_mov", id: x.id, titulo: `${x.tipo} · ${x.monto}` })}
                        alAnular={puedeAnularMovimiento(m) ? pedirAnularMovimiento : undefined}
                        alReactivar={puedeAnularMovimiento(m) ? reactivarMovimiento : undefined}
                        alCambiarFecha={pedirCambiarFecha}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </Tarjeta>
      )}

      {permisos.registrar && (
        <AccionFija>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Link to={`/cuentas/movimiento?cuenta=${c.id}`} className={claseBotonPrimario}>Registrar en esta cuenta</Link>
            <Link to={`/cuentas/${c.id}/varios`} className={`${claseBotonPrimario} !bg-white !text-arca border-[1.5px] border-arca px-4`}>Varios</Link>
          </div>
        </AccionFija>
      )}
      {hoja && (
        <HojaOpciones
          titulo="Persona"
          opciones={[{ valor: "", texto: "Todas las personas" }, ...personas]}
          valor={persona}
          alElegir={(v) => { setPersona(v); setHoja(false); }}
          alCerrar={() => setHoja(false)}
        />
      )}
      {historial && <DialogoHistorial pedido={historial} alCerrar={() => setHistorial(null)} />}
      {pedidoFecha && <DialogoFecha pedido={pedidoFecha} alCerrar={() => setPedidoFecha(null)} />}
      {anular.dialogo}
    </div>
  );
}

/** Una cifra del resumen del mes: nombre a la izquierda y monto a la derecha, siempre en una línea. */
function FilaCifra({ etiqueta, valor, testid, color = "text-stone-700", chico = false }: {
  etiqueta: string;
  valor: string;
  testid?: string;
  color?: string;
  chico?: boolean;
}) {
  return (
    <p className="flex items-baseline justify-between gap-3">
      <span className={`${chico ? "text-sm" : "text-sm font-semibold"} text-stone-600`}>{etiqueta}</span>
      <span data-testid={testid} className={`monto font-titulo font-bold whitespace-nowrap ${chico ? "text-base" : "text-lg"} ${color}`}>{valor}</span>
    </p>
  );
}
