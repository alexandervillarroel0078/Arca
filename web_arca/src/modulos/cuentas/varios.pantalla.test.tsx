// Pantalla «Registrar varios» con la API simulada: filas, totales, envío único, errores por fila del servidor.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorApi } from "../../core/api";
import { hoyLaPazISO } from "../../core/formato";
import { admin, renderPantalla } from "../../test/ayudas";
import { cuentaDe, mov } from "../../test/cuentas";
import type { Yo } from "../auth/api";
import * as api from "./api";
import * as familia from "../familia/api";
import PaginaCuentaDetalle from "./PaginaCuentaDetalle";
import PaginaMovimientosVarios from "./PaginaMovimientosVarios";

vi.mock("./api");
const sesion = vi.hoisted(() => ({ usuario: null as Yo | null, salir: vi.fn(), actualizarUsuario: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => sesion, useUsuarioOpcional: () => sesion.usuario }));
vi.mock("../familia/api");
vi.mock("../historial/DialogoHistorial", () => ({ default: () => <div data-testid="dialogo-historial" /> }));

const m = vi.mocked(api);
const caja = cuentaDe({ id: 1, nombre: "Caja", saldo: "100.00" });
const destino = cuentaDe({ id: 2, nombre: "Banco" });

beforeEach(() => {
  sesion.usuario = admin;
  vi.mocked(familia.listarMiembros).mockResolvedValue([
    { usuario_id: 1, nombre: "Ana Admin", email: "a@t.com", rol: "admin", activo: true },
  ] as never);
  m.obtenerCuenta.mockReset().mockResolvedValue(caja);
  m.listarCuentas.mockReset().mockResolvedValue({ cuentas: [caja, destino], totales: [], privadas_propias: 0 });
  m.listarMovimientosCuentas.mockReset().mockResolvedValue([]);
  m.listarPorConfirmar.mockReset().mockResolvedValue([]);
  m.registrarVarios.mockReset();
});

const abrir = async () => {
  renderPantalla(<PaginaMovimientosVarios />, { ruta: "/cuentas/1/varios", patron: "/cuentas/:id/varios" });
  await screen.findByRole("radiogroup", { name: "Tipo del movimiento 1" });
};
const filas = () => screen.getAllByTestId("fila-varios");

describe("Registrar varios", () => {
  it("el detalle de la cuenta enlaza a «Varios»", async () => {
    renderPantalla(<PaginaCuentaDetalle />, { ruta: "/cuentas/1", patron: "/cuentas/:id" });
    expect(await screen.findByRole("link", { name: "Varios" })).toHaveAttribute("href", "/cuentas/1/varios");
  });

  it("agrega filas, calcula entra/sale/saldo después y envía todo junto en orden", async () => {
    const u = userEvent.setup();
    m.registrarVarios.mockResolvedValue({ movimientos: [mov({ id: 1 }), mov({ id: 2 }), mov({ id: 3 })], saldo: "149.50", deja_saldo_negativo: false });
    await abrir();
    await u.type(screen.getByLabelText("Monto del movimiento 1"), "100");
    await u.type(screen.getByLabelText("Nota del movimiento 1"), "sueldo");
    await u.click(screen.getByRole("button", { name: "+ Agregar movimiento" }));
    await u.click(within(screen.getByRole("radiogroup", { name: "Tipo del movimiento 2" })).getByRole("radio", { name: "Retiro" }));
    await u.type(screen.getByLabelText("Monto del movimiento 2"), "30,50");
    await u.click(screen.getByRole("button", { name: "+ Agregar movimiento" }));
    await u.click(within(screen.getByRole("radiogroup", { name: "Tipo del movimiento 3" })).getByRole("radio", { name: "Traspaso" }));
    await u.type(screen.getByLabelText("Monto del movimiento 3"), "20");
    await u.selectOptions(screen.getByLabelText("Destino del movimiento 3"), "2");

    const resumen = screen.getByTestId("resumen-varios");
    expect(resumen).toHaveTextContent("Bs 100.00");
    expect(resumen).toHaveTextContent("Bs 50.50");
    expect(screen.getByTestId("saldo-despues")).toHaveTextContent("Bs 149.50");

    await u.click(screen.getByRole("button", { name: "Guardar 3 movimientos" }));
    await waitFor(() => expect(m.registrarVarios).toHaveBeenCalledTimes(1));
    const [cuentaId, enviadas, uuid] = m.registrarVarios.mock.calls[0];
    expect(cuentaId).toBe(1);
    expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(enviadas).toEqual([
      { tipo: "deposito", monto: "100", fecha: hoyLaPazISO(), nota: "sueldo", persona_tipo: "sin_identificar" },
      { tipo: "retiro", monto: "30.50", fecha: hoyLaPazISO(), persona_tipo: "sin_identificar" },
      { tipo: "traspaso", monto: "20", cuenta_destino_id: 2, fecha: hoyLaPazISO(), persona_tipo: "sin_identificar" },
    ]);
    expect(await screen.findByText("3 movimientos registrados")).toBeInTheDocument();
    expect(screen.getByTestId("ruta-actual")).toHaveTextContent("/cuentas/1");
  });

  it("con errores no envía nada y marca la fila", async () => {
    const u = userEvent.setup();
    await abrir();
    await u.click(screen.getByRole("button", { name: "+ Agregar movimiento" }));
    await u.type(screen.getByLabelText("Monto del movimiento 1"), "5");
    await u.click(screen.getByRole("button", { name: "Guardar 2 movimientos" }));
    expect(within(filas()[1]).getByText("Escribe el monto")).toBeInTheDocument();
    expect(m.registrarVarios).not.toHaveBeenCalled();
  });

  it("quitar una fila", async () => {
    const u = userEvent.setup();
    await abrir();
    await u.click(screen.getByRole("button", { name: "+ Agregar movimiento" }));
    expect(filas()).toHaveLength(2);
    await u.click(screen.getByRole("button", { name: "Quitar movimiento 2" }));
    expect(filas()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Quitar/ })).not.toBeInTheDocument(); // la última no se quita
  });

  it("los errores por fila del servidor se muestran en su fila y no se sale de la pantalla", async () => {
    const u = userEvent.setup();
    m.registrarVarios.mockRejectedValue(new ErrorApi(422, "No se guardó nada: 1 fila tiene errores", {
      mensaje: "No se guardó nada: 1 fila tiene errores", filas: [{ fila: 1, detalle: "La cuenta destino está anulada" }],
    }));
    await abrir();
    await u.type(screen.getByLabelText("Monto del movimiento 1"), "5");
    await u.click(screen.getByRole("button", { name: "+ Agregar movimiento" }));
    await u.type(screen.getByLabelText("Monto del movimiento 2"), "6");
    await u.click(screen.getByRole("button", { name: "Guardar 2 movimientos" }));
    expect(await within(filas()[1]).findByText("La cuenta destino está anulada")).toBeInTheDocument();
    expect(filas()[1]).toHaveAttribute("data-error-servidor", "si");
    expect(screen.getByText("No se guardó nada: 1 fila tiene errores")).toBeInTheDocument();
    // al corregir la fila, su error desaparece; el reintento usa el MISMO identificador
    await u.type(screen.getByLabelText("Monto del movimiento 2"), "0");
    expect(within(filas()[1]).queryByText("La cuenta destino está anulada")).not.toBeInTheDocument();
    m.registrarVarios.mockResolvedValue({ movimientos: [mov(), mov({ id: 2 })], saldo: "-1.00", deja_saldo_negativo: true });
    await u.click(screen.getByRole("button", { name: "Guardar 2 movimientos" }));
    await waitFor(() => expect(m.registrarVarios).toHaveBeenCalledTimes(2));
    expect(m.registrarVarios.mock.calls[1][2]).toBe(m.registrarVarios.mock.calls[0][2]);
    expect(await screen.findByText(/quedó en negativo/)).toBeInTheDocument();
  });

  it("avisa antes de guardar si la cuenta quedará en negativo", async () => {
    const u = userEvent.setup();
    await abrir();
    await u.click(within(screen.getByRole("radiogroup", { name: "Tipo del movimiento 1" })).getByRole("radio", { name: "Retiro" }));
    await u.type(screen.getByLabelText("Monto del movimiento 1"), "150");
    expect(screen.getByTestId("aviso-negativo")).toBeInTheDocument();
    expect(screen.getByTestId("saldo-despues")).toHaveTextContent("-Bs 50.00");
  });

  it("sin permiso de registrar no muestra el formulario", async () => {
    m.obtenerCuenta.mockResolvedValue(cuentaDe({ puede_registrar: false, es_dueno: false }));
    renderPantalla(<PaginaMovimientosVarios />, { ruta: "/cuentas/1/varios", patron: "/cuentas/:id/varios" });
    expect(await screen.findByText(/Solo el dueño o el encargado/)).toBeInTheDocument();
    expect(screen.queryByTestId("fila-varios")).not.toBeInTheDocument();
  });
});
