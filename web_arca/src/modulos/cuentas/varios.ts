// Lógica (sin pantalla) de la carga de VARIOS movimientos de una cuenta: filas, validación, totales y envío.
// Mismas reglas que el formulario de uno (montos.ts, fechaHora.ts); el servidor manda y guarda todo o nada.
import type { ErrorFilaVarios, FilaVariosEnvio, PersonaTipo, TipoFilaVarios } from "./api";
import { erroresFechaHora, normalizarHora, type Ahora } from "./fechaHora";
import { diaMes } from "../../core/formato";
import { aMonto, errorDeMonto, type Moneda, type Monto } from "./montos";

export const MAX_FILAS = 30;
export const TIPOS_FILA: TipoFilaVarios[] = ["deposito", "retiro", "traspaso"];

export interface Fila {
  clave: number; // solo para React: no se envía
  tipo: TipoFilaVarios;
  monto: string;
  comision: string;
  destinoId: number | null;
  fecha: string;
  hora: string;
  nota: string;
  personaTipo: PersonaTipo;
  miembroId: number | null;
  otra: string;
}

export type ErroresFila = Partial<Record<"monto" | "comision" | "destino" | "fecha" | "hora" | "persona", string>>;

let siguienteClave = 1;

/** Fila vacía. Si hay una anterior, copia su tipo, fecha y destino (lo habitual al pasar un extracto). */
export function filaNueva(hoy: string, anterior?: Fila): Fila {
  return {
    clave: siguienteClave++,
    tipo: anterior?.tipo ?? "deposito",
    monto: "",
    comision: "",
    destinoId: anterior?.tipo === "traspaso" ? anterior.destinoId : null,
    fecha: anterior?.fecha ?? hoy,
    hora: "",
    nota: "",
    personaTipo: "sin_identificar",
    miembroId: null,
    otra: "",
  };
}

/** Errores de una fila (vacío si está bien). `cripto`: solo así un retiro admite comisión. */
export function erroresDeFila(f: Fila, moneda: Moneda, cripto: boolean, destinosValidos: number[], ahora: Ahora): ErroresFila {
  const e: ErroresFila = {};
  const fh = erroresFechaHora(f.fecha, f.hora, ahora);
  const monto = errorDeMonto(f.monto, moneda);
  if (monto) e.monto = monto;
  if (f.tipo === "retiro" && cripto) {
    const c = errorDeMonto(f.comision, moneda, { positivo: false, obligatorio: false });
    if (c) e.comision = c;
  }
  if (f.tipo === "traspaso" && (f.destinoId === null || !destinosValidos.includes(f.destinoId))) e.destino = "Elige la cuenta de destino";
  if (fh.fecha) e.fecha = fh.fecha;
  if (fh.hora) e.hora = fh.hora;
  if (f.personaTipo === "miembro" && f.miembroId === null) e.persona = "Elige a la persona";
  if (f.personaTipo === "otra" && !f.otra.trim()) e.persona = "Escribe el nombre";
  return e;
}

const limpio = (t: string) => t.trim().replace(",", ".");

/** Lo que la fila suma (+) o resta (−) a la cuenta, o null si el monto aún no es válido. */
export function efectoDeFila(f: Fila, cripto: boolean): Monto | null {
  const m = aMonto(limpio(f.monto));
  if (m === null) return null;
  if (f.tipo === "deposito") return m;
  const comision = f.tipo === "retiro" && cripto && f.comision.trim() ? aMonto(limpio(f.comision)) ?? 0n : 0n;
  return -(m + comision);
}

export interface Totales {
  entra: Monto;
  sale: Monto;
  saldoFinal: Monto | null; // null si no se conoce el saldo actual
}

/** Totales de lo escrito hasta ahora (las filas con monto inválido no cuentan). */
export function totales(filas: Fila[], cripto: boolean, saldoActual: Monto | null): Totales {
  let entra = 0n;
  let sale = 0n;
  for (const f of filas) {
    const e = efectoDeFila(f, cripto);
    if (e === null) continue;
    if (e >= 0n) entra += e;
    else sale += -e;
  }
  return { entra, sale, saldoFinal: saldoActual === null ? null : saldoActual + entra - sale };
}

/** Cuerpo de una fila para el servidor (sin lo que no corresponde a su tipo). */
export function aEnvio(f: Fila, cripto: boolean): FilaVariosEnvio {
  const persona =
    f.personaTipo === "miembro" ? { persona_tipo: "miembro" as const, persona_usuario_id: f.miembroId ?? undefined }
    : f.personaTipo === "otra" ? { persona_tipo: "otra" as const, persona_nombre: f.otra.trim() }
    : { persona_tipo: "sin_identificar" as const };
  return {
    tipo: f.tipo,
    monto: limpio(f.monto),
    ...(f.tipo === "retiro" && cripto && f.comision.trim() ? { comision: limpio(f.comision) } : {}),
    ...(f.tipo === "traspaso" && f.destinoId !== null ? { cuenta_destino_id: f.destinoId } : {}),
    fecha: f.fecha,
    ...(normalizarHora(f.hora) ? { hora: normalizarHora(f.hora) } : {}),
    ...(f.nota.trim() ? { nota: f.nota.trim() } : {}),
    ...persona,
  };
}

/** Errores por fila del 422 de la carga (`detail.filas`), o null si el error no es de ese tipo. */
export function erroresDelServidor(detalle: unknown): Record<number, string> | null {
  const filas = (detalle as { filas?: unknown } | null)?.filas;
  if (!Array.isArray(filas)) return null;
  const salida: Record<number, string> = {};
  for (const x of filas as ErrorFilaVarios[]) {
    if (typeof x?.fila === "number" && typeof x?.detalle === "string") salida[x.fila] = salida[x.fila] ? `${salida[x.fila]}. ${x.detalle}` : x.detalle;
  }
  return salida;
}

/** Copia de una fila (mismo tipo, monto, destino, fecha, nota y persona) con su propia clave. */
export const duplicarFila = (f: Fila): Fila => ({ ...f, clave: siguienteClave++ });

/** ¿Hay algo escrito que se perdería al salir? (más de una fila, o un monto o una nota en la única). */
export const hayAlgoEscrito = (filas: Fila[]): boolean =>
  filas.length > 1 || filas.some((f) => f.monto.trim() !== "" || f.nota.trim() !== "");

/** El día anterior a `iso` (AAAA-MM-DD), sin zona horaria. */
export function diaAnterior(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  const x = new Date(Date.UTC(a, m - 1, d - 1));
  return x.toISOString().slice(0, 10);
}

/** "Hoy", "Ayer" o "2 dic" (para la fila compacta y los atajos de fecha). */
export function etiquetaFecha(fecha: string, hoy: string): string {
  if (fecha === hoy) return "Hoy";
  if (fecha === diaAnterior(hoy)) return "Ayer";
  return diaMes(fecha);
}
