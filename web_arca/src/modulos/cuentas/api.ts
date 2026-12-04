// Cliente de /api/cuentas. SOLO EN LINEA: se usa `api()` directo, sin pasar por la cola ni por el cache de pantallas
// de lectura ni la cola de envíos: ninguna respuesta de cuentas se guarda en el aparato.
import { api } from "../../core/api";
import type { Auditoria } from "../../core/tipos";
import type { Visibilidad } from "../privacidad/visibilidad";
import type { TipoCuenta } from "./matriz";
import type { Moneda } from "./montos";

export interface Cuenta extends Auditoria {
  id: number;
  nombre: string;
  tipo: TipoCuenta;
  banco: string | null;
  banco_otro: string | null;
  moneda: Moneda;
  ultimos4: string | null;
  saldo_inicial: string;
  saldo: string; // calculado por el servidor
  saldo_negativo: boolean;
  visibilidad: Visibilidad;
  compartido_con: number[];
  usuario_id: number;
  usuario_nombre: string;
  encargado_id: number | null;
  encargado_nombre: string | null;
  es_dueno: boolean;
  puede_registrar: boolean;
}

export interface TotalMoneda {
  moneda: Moneda;
  total: string;
  cuentas: number;
  hay_negativas: boolean;
}
export interface Cuentas {
  cuentas: Cuenta[];
  totales: TotalMoneda[];
  privadas_propias: number;
}

export type TipoMovimiento = "deposito" | "retiro" | "traspaso" | "ajuste";
export type PersonaTipo = "miembro" | "otra" | "sin_identificar";

export interface MovimientoCuenta extends Auditoria {
  id: number;
  tipo: TipoMovimiento;
  moneda: Moneda;
  monto: string;
  comision: string | null;
  sentido: "entrada" | "salida" | null;
  saldo_previo: string | null;
  saldo_declarado: string | null;
  fecha: string;
  hora: string | null; // "HH:MM", hora local de La Paz; nula en los movimientos registrados antes de la hora
  nota: string | null;
  cuenta_id: number | null; // nulo: una cuenta que no ves ("otra cuenta")
  cuenta_nombre: string;
  cuenta_destino_id: number | null;
  cuenta_destino_nombre: string | null;
  persona_tipo: PersonaTipo;
  persona_usuario_id: number | null;
  persona_nombre: string | null;
  usuario_id: number;
  usuario_nombre: string;
  puede_registrar: boolean;
  efecto: string | null; // solo en la lista de una cuenta
  saldo_resultante: string | null; // solo al crear o reactivar
  deja_saldo_negativo: boolean | null;
  // Fuente de pago (0010): creado por un gasto, ingreso o apoyo. De SOLO LECTURA en Cuentas: solo se confirma o rechaza.
  estado?: EstadoPago; // sin dato = confirmado (solo lo confirmado suma al saldo)
  vinculado?: boolean;
  origen_tipo?: "gasto" | "ingreso" | "apoyo" | null;
  origen_id?: number | null; // solo si ves el registro de origen
  origen_clase?: "movimiento" | "apoyo" | null;
  origen_detalle?: string | null; // categoría o beneficiario (solo si ves el registro)
  origen_fecha?: string | null;
  hora_registrada?: string | null;
  confirmado_por_nombre?: string | null;
  confirmado_en?: string | null;
  motivo_rechazo?: string | null;
  puede_confirmar?: boolean;
  confirma_nombre?: string | null; // pendiente: quién debe confirmarlo
}

export type EstadoPago = "pendiente" | "confirmado" | "rechazado";

/** Cuenta que se puede elegir como "Banco" al registrar (activa, en Bs, de banco, que ves). */
export interface CuentaFuente {
  id: number;
  nombre: string;
  tipo: TipoCuenta;
  banco: string | null;
  banco_otro: string | null;
  ultimos4: string | null;
  directo: boolean; // eres dueño o encargado: se registra directo
  confirma_nombre: string | null; // si no: quién debe confirmarlo
}

export interface RechazoAviso {
  id: number;
  origen_clase: "movimiento" | "apoyo";
  origen_id: number;
  origen_tipo: "gasto" | "ingreso" | "apoyo";
  monto: string;
  fecha: string;
  cuenta_nombre: string;
  rechazado_por_nombre: string;
  motivo: string | null;
  rechazado_en: string;
}
export interface ResumenPorConfirmar {
  cantidad: number;
  rechazos: RechazoAviso[];
}

export interface Catalogo {
  monedas: Record<string, number>;
  monedas_por_tipo: Record<string, string[]>;
  bancos: string[];
  plataformas: string[];
  aviso_nota: string;
}

export interface Persona {
  persona_tipo: PersonaTipo;
  persona_usuario_id?: number;
  persona_nombre?: string;
}

export const listarCuentas = (verAnuladas = false) => api<Cuentas>(`/cuentas${verAnuladas ? "?ver_anuladas=true" : ""}`);
export const obtenerCuenta = (id: number) => api<Cuenta>(`/cuentas/${id}`);
export const catalogo = () => api<Catalogo>("/cuentas/catalogo");

export interface CuentaNueva {
  nombre: string;
  tipo: TipoCuenta;
  moneda: Moneda;
  banco?: string;
  banco_otro?: string;
  ultimos4?: string;
  saldo_inicial: string;
  encargado_id?: number;
  visibilidad: Visibilidad;
  compartido_con?: number[];
  uuid_cliente?: string;
}
export const crearCuenta = (c: CuentaNueva) => api<Cuenta>("/cuentas", { metodo: "POST", cuerpo: c });
export const editarCuenta = (id: number, cambios: Record<string, unknown>) =>
  api<Cuenta>(`/cuentas/${id}`, { metodo: "PATCH", cuerpo: cambios });
export const anularCuenta = (c: Cuenta, motivo: string) =>
  api<Cuenta>(`/cuentas/${c.id}/anular`, { metodo: "POST", cuerpo: { motivo: motivo || null, version_base: c.version } });
export const reactivarCuenta = (c: Cuenta) =>
  api<Cuenta>(`/cuentas/${c.id}/reactivar`, { metodo: "POST", cuerpo: { version_base: c.version } });

export interface FiltrosMovimientos {
  cuenta?: number;
  desde?: string;
  hasta?: string;
  verAnulados?: boolean;
  limite?: number;
}
export function listarMovimientosCuentas(f: FiltrosMovimientos = {}) {
  const q = new URLSearchParams({ limite: String(f.limite ?? 200) });
  if (f.desde) q.set("desde", f.desde);
  if (f.hasta) q.set("hasta", f.hasta);
  if (f.verAnulados) q.set("ver_anulados", "true");
  const base = f.cuenta !== undefined ? `/cuentas/${f.cuenta}/movimientos` : "/cuentas/movimientos";
  return api<MovimientoCuenta[]>(`${base}?${q.toString()}`);
}

interface Comun extends Persona {
  fecha: string;
  hora?: string; // "HH:MM" de La Paz; sin hora y con fecha de hoy, el servidor pone la actual
  nota?: string;
  uuid_cliente?: string;
}
export const registrarDeposito = (cuenta: number, d: Comun & { monto: string }) =>
  api<MovimientoCuenta>(`/cuentas/${cuenta}/depositos`, { metodo: "POST", cuerpo: d });
export const registrarRetiro = (cuenta: number, d: Comun & { monto: string; comision?: string }) =>
  api<MovimientoCuenta>(`/cuentas/${cuenta}/retiros`, { metodo: "POST", cuerpo: d });
export const registrarAjuste = (cuenta: number, d: Comun & { saldo_declarado: string }) =>
  api<MovimientoCuenta>(`/cuentas/${cuenta}/ajustes`, { metodo: "POST", cuerpo: d });
export const registrarTraspaso = (d: Comun & { cuenta_id: number; cuenta_destino_id: number; monto: string }) =>
  api<MovimientoCuenta>("/cuentas/traspasos", { metodo: "POST", cuerpo: d });

export const anularMovimientoCuenta = (m: MovimientoCuenta, motivo: string) =>
  api<MovimientoCuenta>(`/cuentas/movimientos/${m.id}/anular`, { metodo: "POST", cuerpo: { motivo: motivo || null, version_base: m.version } });
/**
 * Corrige SOLO la fecha y la hora (nunca de un ajuste por conteo; el servidor lo rechaza). `hora: null` la quita.
 * Un 409 = alguien lo cambió antes.
 */
export const cambiarFechaMovimientoCuenta = (m: MovimientoCuenta, fecha: string, hora: string | null) =>
  api<MovimientoCuenta>(`/cuentas/movimientos/${m.id}`, { metodo: "PATCH", cuerpo: { fecha, hora, version_base: m.version } });
export const reactivarMovimientoCuenta = (m: MovimientoCuenta) =>
  api<MovimientoCuenta>(`/cuentas/movimientos/${m.id}/reactivar`, { metodo: "POST", cuerpo: { version_base: m.version } });

// ------------------------------------------------------------------ fuente de pago (0010)
export const listarFuentes = () => api<CuentaFuente[]>("/cuentas/fuentes");
export const listarPorConfirmar = () => api<MovimientoCuenta[]>("/cuentas/por-confirmar");
export const resumenPorConfirmar = () => api<ResumenPorConfirmar>("/cuentas/por-confirmar/resumen");
export const confirmarPago = (m: MovimientoCuenta) =>
  api<MovimientoCuenta>(`/cuentas/movimientos/${m.id}/confirmar`, { metodo: "POST", cuerpo: { version_base: m.version } });
export const rechazarPago = (m: MovimientoCuenta, motivo: string) =>
  api<MovimientoCuenta>(`/cuentas/movimientos/${m.id}/rechazar`, {
    metodo: "POST",
    cuerpo: { motivo: motivo || null, version_base: m.version },
  });

// ------------------------------------------------------------------ varios movimientos en una carga
export type TipoFilaVarios = "deposito" | "retiro" | "traspaso";
export interface FilaVariosEnvio extends Persona {
  tipo: TipoFilaVarios;
  monto: string;
  comision?: string;
  cuenta_destino_id?: number;
  fecha: string;
  hora?: string;
  nota?: string;
}
export interface VariosResultado {
  movimientos: MovimientoCuenta[];
  saldo: string;
  deja_saldo_negativo: boolean;
}
/** Error de una fila en el 422 de la carga (`fila` empieza en 0). */
export interface ErrorFilaVarios {
  fila: number;
  detalle: string;
}
/** Varios depósitos, retiros y traspasos de UNA cuenta: el servidor guarda TODOS o NINGUNO. */
export const registrarVarios = (cuenta: number, filas: FilaVariosEnvio[], uuid_cliente: string) =>
  api<VariosResultado>(`/cuentas/${cuenta}/varios`, { metodo: "POST", cuerpo: { filas, uuid_cliente } });

// ------------------------------------------------------------------ resumen por tramos (gráficas de la cuenta)
/** Cómo se agrupan las gráficas: tramos CALENDARIO (la semana va de lunes a domingo). */
export type Agrupacion = "dia" | "semana" | "mes" | "anio";

/** Un tramo de la cuenta: solo movimientos activos y confirmados (como el saldo). Montos como texto. */
export interface TramoCuenta {
  inicio: string; // "AAAA-MM-DD", primer día del tramo
  fin: string; // último día del tramo (puede ser posterior a hoy en el tramo actual)
  entro: string; // depósitos
  salio: string; // retiros (con comisión de red)
  traspasos_entrada: string;
  traspasos_salida: string;
  ajustes: string; // neto, con signo
  variacion: string;
  saldo_cierre: string;
  saldo_negativo: boolean;
}
export interface ResumenCuenta {
  cuenta_id: number;
  moneda: Cuenta["moneda"];
  agrupar: Agrupacion;
  tramos: TramoCuenta[]; // del más antiguo al actual
  saldo: string;
}
export const resumenCuenta = (cuenta: number, agrupar: Agrupacion, cantidad: number) =>
  api<ResumenCuenta>(`/cuentas/${cuenta}/resumen?agrupar=${agrupar}&cantidad=${cantidad}`);
