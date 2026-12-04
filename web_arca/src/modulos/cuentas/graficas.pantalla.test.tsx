// Gráficas en el detalle de la cuenta con la API simulada: se abren con el botón, eligen agrupación y cantidad, y
// tocar un tramo lleva el detalle a su mes (menos el año).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mesActual, mesDesplazado } from "../../core/formato";
import { admin, renderPantalla } from "../../test/ayudas";
import { cuentaDe } from "../../test/cuentas";
import type { Yo } from "../auth/api";
import * as api from "./api";
import * as familia from "../familia/api";
import PaginaCuentaDetalle from "./PaginaCuentaDetalle";

vi.mock("./api");
const sesion = vi.hoisted(() => ({ usuario: null as Yo | null, salir: vi.fn(), actualizarUsuario: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => sesion, useUsuarioOpcional: () => sesion.usuario }));
vi.mock("../familia/api");
vi.mock("../historial/DialogoHistorial", () => ({ default: () => <div data-testid="dialogo-historial" /> }));

const m = vi.mocked(api);
const ACTUAL = mesActual();
const ANTERIOR = mesDesplazado(ACTUAL, -1);
const tramo = (inicio: string, fin: string, c: Partial<api.TramoCuenta> = {}): api.TramoCuenta => ({
  inicio, fin, entro: "0.00", salio: "0.00", traspasos_entrada: "0.00", traspasos_salida: "0.00", ajustes: "0.00",
  variacion: "0.00", saldo_cierre: "0.00", saldo_negativo: false, ...c,
});

const RESPUESTAS: Record<api.Agrupacion, api.TramoCuenta[]> = {
  mes: [
    tramo(`${ANTERIOR}-01`, `${ANTERIOR}-28`, { salio: "20.00", variacion: "-20.00", saldo_cierre: "-20.00", saldo_negativo: true }),
    tramo(`${ACTUAL}-01`, `${ACTUAL}-28`, { entro: "50.00", variacion: "50.00", saldo_cierre: "30.00", traspasos_salida: "5.00" }),
  ],
  semana: [
    tramo(`${ANTERIOR}-20`, `${ANTERIOR}-26`, { entro: "8.00", variacion: "8.00", saldo_cierre: "8.00" }),
    tramo(`${ACTUAL}-02`, `${ACTUAL}-08`, { saldo_cierre: "8.00" }),
  ],
  dia: [
    tramo(`${ANTERIOR}-27`, `${ANTERIOR}-27`, { entro: "3.00", variacion: "3.00", saldo_cierre: "3.00" }),
    tramo(`${ACTUAL}-02`, `${ACTUAL}-02`, { salio: "1.00", variacion: "-1.00", saldo_cierre: "2.00" }),
  ],
  anio: [tramo(`${ACTUAL.slice(0, 4)}-01-01`, `${ACTUAL.slice(0, 4)}-12-31`, { entro: "70.00", variacion: "70.00", saldo_cierre: "70.00" })],
};

beforeEach(() => {
  sesion.usuario = admin;
  vi.mocked(familia.listarMiembros).mockResolvedValue([] as never);
  m.obtenerCuenta.mockReset().mockResolvedValue(cuentaDe({ saldo: "30.00" }));
  m.listarMovimientosCuentas.mockReset().mockResolvedValue([]);
  m.resumenCuenta.mockReset().mockImplementation(async (_c, agrupar) => ({
    cuenta_id: 1, moneda: "BS", agrupar, saldo: "30.00", tramos: RESPUESTAS[agrupar],
  }));
});

const abrir = async () => {
  const u = userEvent.setup();
  renderPantalla(<PaginaCuentaDetalle />, { ruta: "/cuentas/1", patron: "/cuentas/:id" });
  await u.click(await screen.findByRole("button", { name: /Ver gráficas/ }));
  await screen.findByTestId("linea-saldo");
  return u;
};
const agruparPor = (nombre: string) => within(screen.getByRole("radiogroup", { name: "Agrupar por" })).getByRole("radio", { name: nombre });

describe("Gráficas de la cuenta", () => {
  it("están ocultas hasta tocar «Ver gráficas» y abren por mes, 6 meses", async () => {
    renderPantalla(<PaginaCuentaDetalle />, { ruta: "/cuentas/1", patron: "/cuentas/:id" });
    const boton = await screen.findByRole("button", { name: /Ver gráficas/ });
    expect(screen.queryByTestId("graficas-cuenta")).not.toBeInTheDocument();
    expect(m.resumenCuenta).not.toHaveBeenCalled();
    await userEvent.click(boton);
    expect(await screen.findByTestId("linea-saldo")).toBeInTheDocument();
    expect(m.resumenCuenta).toHaveBeenCalledWith(1, "mes", 6);
    expect(agruparPor("Mes")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "6 meses" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /Ocultar gráficas/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("por mes: saldo, negativos con aviso en texto, entró/salió y lo aparte", async () => {
    await abrir();
    expect(screen.getByTestId("saldo-ultimo")).toHaveTextContent("Bs 30.00");
    expect(screen.getByTestId("linea-saldo")).toHaveAttribute("aria-label", expect.stringContaining("-Bs 20.00"));
    expect(screen.getByTestId("meses-negativos")).toHaveTextContent("Cerró en negativo");
    const filas = screen.getAllByTestId("barra-mes-cuenta");
    expect(filas).toHaveLength(2);
    expect(filas[0]).toHaveTextContent("Entró Bs 50.00 · Salió Bs 0.00"); // el más reciente primero
    expect(within(filas[0]).getByTestId("aparte-mes")).toHaveTextContent("−Bs 5.00");
    expect(within(filas[1]).queryByTestId("aparte-mes")).not.toBeInTheDocument();
  });

  it("elegir 12 meses vuelve a pedir; tocar un mes lo elige en el detalle", async () => {
    const u = await abrir();
    await u.click(screen.getByRole("radio", { name: "12 meses" }));
    await waitFor(() => expect(m.resumenCuenta).toHaveBeenLastCalledWith(1, "mes", 12));

    const anterior = screen.getAllByTestId("barra-mes-cuenta")[1];
    await u.click(within(anterior).getByRole("button"));
    await waitFor(() => expect(within(anterior).getByRole("button")).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() => expect(m.listarMovimientosCuentas).toHaveBeenLastCalledWith(expect.objectContaining({ desde: `${ANTERIOR}-01` })));
  });

  it("por semana: pide 4 semanas, cambia los títulos y tocar una semana lleva a su mes", async () => {
    const u = await abrir();
    await u.click(agruparPor("Semana"));
    await waitFor(() => expect(m.resumenCuenta).toHaveBeenLastCalledWith(1, "semana", 4));
    expect(await screen.findByRole("heading", { name: "Saldo al cierre de cada semana" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "4 semanas" })).toHaveAttribute("aria-checked", "true");
    const filas = screen.getAllByTestId("barra-mes-cuenta");
    expect(filas[1]).toHaveTextContent("Entró Bs 8.00");
    await u.click(within(filas[1]).getByRole("button"));
    await waitFor(() => expect(m.listarMovimientosCuentas).toHaveBeenLastCalledWith(expect.objectContaining({ desde: `${ANTERIOR}-01` })));
  });

  it("por día: columnas con sus cifras para el lector; tocar un día muestra sus cifras y lleva a su mes", async () => {
    const u = await abrir();
    await u.click(agruparPor("Día"));
    await waitFor(() => expect(m.resumenCuenta).toHaveBeenLastCalledWith(1, "dia", 7));
    const dias = await screen.findAllByTestId("barra-dia-cuenta");
    expect(dias).toHaveLength(2);
    expect(dias[1]).toHaveAttribute("aria-pressed", "true"); // empieza en el último día
    expect(screen.getByTestId("dia-visto")).toHaveTextContent("Salió Bs 1.00");
    expect(dias[0]).toHaveAccessibleName(expect.stringContaining("entró Bs 3.00"));

    await u.click(dias[0]);
    expect(dias[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("dia-visto")).toHaveTextContent("Entró Bs 3.00");
    await waitFor(() => expect(m.listarMovimientosCuentas).toHaveBeenLastCalledWith(expect.objectContaining({ desde: `${ANTERIOR}-01` })));

    await u.click(screen.getByRole("radio", { name: "14 días" }));
    await waitFor(() => expect(m.resumenCuenta).toHaveBeenLastCalledWith(1, "dia", 14));
  });

  it("por año: sin elegir cantidad y las filas no se tocan", async () => {
    const u = await abrir();
    await u.click(agruparPor("Año"));
    await waitFor(() => expect(m.resumenCuenta).toHaveBeenLastCalledWith(1, "anio", 20));
    expect(screen.queryByRole("radiogroup", { name: "Cuánto mostrar" })).not.toBeInTheDocument();
    const filas = await screen.findAllByTestId("barra-mes-cuenta");
    expect(filas[0]).toHaveTextContent(ACTUAL.slice(0, 4));
    expect(within(filas[0]).queryByRole("button")).not.toBeInTheDocument();
  });
});
