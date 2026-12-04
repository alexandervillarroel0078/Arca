// Geometría y textos de las gráficas de una cuenta (sin pantalla): agrupaciones, etiquetas de cada tramo,
// la línea del saldo y el largo de las barras.
// Los montos llegan como texto exacto; para dibujar basta un número aproximado (las cifras que se leen salen del texto).
import { diaMes, nombreMes } from "../../core/formato";
import type { Agrupacion, TramoCuenta } from "./api";
import { aMonto } from "./montos";

export interface OpcionAgrupacion {
  valor: Agrupacion;
  nombre: string; // en el selector
  singular: string; // "Saldo al cierre de cada …"
  /** Cantidades para elegir; vacía = una sola cantidad fija (`porDefecto`). */
  cantidades: readonly number[];
  porDefecto: number;
  unidad: string; // "7 días"
}

/** Día y semana miran poco tiempo (en un celular 30 barras no se leen); el año muestra toda la vida de la cuenta. */
export const AGRUPACIONES: readonly OpcionAgrupacion[] = [
  { valor: "dia", nombre: "Día", singular: "día", cantidades: [7, 14], porDefecto: 7, unidad: "días" },
  { valor: "semana", nombre: "Semana", singular: "semana", cantidades: [4, 8, 12], porDefecto: 4, unidad: "semanas" },
  { valor: "mes", nombre: "Mes", singular: "mes", cantidades: [3, 6, 12], porDefecto: 6, unidad: "meses" },
  { valor: "anio", nombre: "Año", singular: "año", cantidades: [], porDefecto: 20, unidad: "años" },
];
export const AGRUPACION_POR_DEFECTO: Agrupacion = "mes";
export const opcionDe = (a: Agrupacion): OpcionAgrupacion => AGRUPACIONES.find((o) => o.valor === a)!;

/** El mes ("AAAA-MM") al que lleva tocar un tramo: el de su primer día (una semana que cruza meses va al primero). */
export const mesDeTramo = (t: Pick<TramoCuenta, "inicio">): string => t.inicio.slice(0, 7);

/** ¿Tocar un tramo lleva al detalle? Todos menos el año (el detalle muestra meses). */
export const tramoTocable = (a: Agrupacion) => a !== "anio";

/**
 * Texto de un tramo: "1 dic (lun)", "30 nov – 6 dic", "Diciembre 2026", "2026".
 * `corto` para el eje de la línea: "1 dic", "30 nov", "dic 26", "2026".
 */
export function etiquetaTramo(t: Pick<TramoCuenta, "inicio" | "fin">, a: Agrupacion, corto = false): string {
  if (a === "dia") return diaMes(t.inicio, !corto);
  if (a === "semana") {
    if (corto) return diaMes(t.inicio);
    const mismoMes = t.inicio.slice(0, 7) === t.fin.slice(0, 7);
    const desde = mismoMes ? String(Number(t.inicio.slice(8, 10))) : diaMes(t.inicio);
    return `${desde} – ${diaMes(t.fin)}`;
  }
  if (a === "mes") return corto ? `${nombreMes(mesDeTramo(t), true)} ${t.inicio.slice(2, 4)}` : nombreMes(mesDeTramo(t));
  return t.inicio.slice(0, 4);
}

/** Número aproximado de un monto en texto (solo para dibujar). */
export const aproximado = (texto: string): number => {
  const m = aMonto(texto);
  return m === null ? 0 : Number(m) / 1e8;
};

export interface Punto {
  x: number;
  y: number;
  negativo: boolean;
}

/**
 * Puntos de la línea del saldo al cierre de cada tramo dentro de un lienzo `ancho` x `alto` con `margen`.
 * La escala siempre incluye el cero (se dibuja su línea) para que un saldo negativo se vea por debajo.
 */
export function puntosSaldo(tramos: Pick<TramoCuenta, "saldo_cierre" | "saldo_negativo">[], ancho: number, alto: number, margen = 8): { puntos: Punto[]; yCero: number } {
  const valores = tramos.map((m) => aproximado(m.saldo_cierre));
  const max = Math.max(0, ...valores);
  const min = Math.min(0, ...valores);
  const rango = max - min || 1;
  const alturaUtil = alto - margen * 2;
  const y = (v: number) => margen + ((max - v) / rango) * alturaUtil;
  const paso = tramos.length > 1 ? (ancho - margen * 2) / (tramos.length - 1) : 0;
  const puntos = valores.map((v, i) => ({
    x: tramos.length > 1 ? margen + i * paso : ancho / 2,
    y: y(v),
    negativo: tramos[i].saldo_negativo,
  }));
  return { puntos, yCero: y(0) };
}

/** El mayor entre lo que entró y lo que salió en todos los tramos (base del largo de las barras); nunca 0. */
export function maximoBarras(tramos: Pick<TramoCuenta, "entro" | "salio">[]): number {
  return Math.max(...tramos.flatMap((m) => [aproximado(m.entro), aproximado(m.salio)]), 0) || 1;
}

/** Porcentaje del largo de una barra (un monto 0 no dibuja nada; uno mínimo se ve al menos un poco). */
export function largo(texto: string, maximo: number): number {
  const v = aproximado(texto);
  if (v <= 0) return 0;
  return Math.max(2, Math.min(100, (v / maximo) * 100));
}

/** ¿Hubo traspasos o ajustes en el tramo? (se muestran aparte, como en el detalle). */
export const tieneAparte = (m: Pick<TramoCuenta, "traspasos_entrada" | "traspasos_salida" | "ajustes">) =>
  [m.traspasos_entrada, m.traspasos_salida, m.ajustes].some((t) => aproximado(t) !== 0);
