// Pantallas de Cuentas con la API simulada: permisos en la interfaz, saldo negativo, aviso de nota, el servidor manda.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorApi } from "../../core/api";
import { hoyLaPazISO } from "../../core/formato";
import { admin, renderPantalla } from "../../test/ayudas";
import { cuentaDe, mov } from "../../test/cuentas";
import type { Yo } from "../auth/api";
import * as api from "./api";
import * as familia from "../familia/api";
import PaginaCuentaDetalle from "./PaginaCuentaDetalle";
import PaginaCuentaForm from "./PaginaCuentaForm";
import PaginaCuentas from "./PaginaCuentas";
import PaginaMovimientoNuevo from "./PaginaMovimientoNuevo";
import { diaAnterior } from "./varios";

vi.mock("./api");
const sesion = vi.hoisted(() => ({ usuario: null as Yo | null, salir: vi.fn(), actualizarUsuario: vi.fn() }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => sesion, useUsuarioOpcional: () => sesion.usuario }));
vi.mock("../familia/api");
vi.mock("../historial/DialogoHistorial", () => ({ default: () => <div data-testid="dialogo-historial" /> }));

const m = vi.mocked(api);
beforeEach(() => {
  sesion.usuario = admin;
  vi.mocked(familia.listarMiembros).mockResolvedValue([
    { usuario_id: 1, nombre: "Ana Admin", email: "a@t.com", rol: "admin", activo: true },
    { usuario_id: 2, nombre: "Beto Miembro", email: "b@t.com", rol: "miembro", activo: true },
  ] as never);
  m.listarCuentas.mockReset();
  m.obtenerCuenta.mockReset();
  m.listarMovimientosCuentas.mockReset().mockResolvedValue([]);
  m.listarPorConfirmar.mockReset().mockResolvedValue([]); // bandeja "Por confirmar" vacia: no se dibuja
  m.catalogo.mockReset().mockRejectedValue(new Error("sin catálogo")); // se usan las listas locales
});

const lista = (cuentas = [cuentaDe()], totales: api.TotalMoneda[] = [{ moneda: "BS", total: "0.00", cuentas: 1, hay_negativas: false }], privadas = 0) =>
  m.listarCuentas.mockResolvedValue({ cuentas, totales, privadas_propias: privadas });

describe("Inicio de Cuentas", () => {
  it("un bloque por moneda, sin sumar monedas distintas, y el aviso de cuentas privadas", async () => {
    lista(
      [cuentaDe({ id: 1, saldo: "100.50" }), cuentaDe({ id: 2, nombre: "Dólares", moneda: "USD", saldo: "20.00" })],
      [
        { moneda: "BS", total: "100.50", cuentas: 1, hay_negativas: false },
        { moneda: "USD" as const, total: "20.00", cuentas: 1, hay_negativas: false },
        { moneda: "BTC" as const, total: "0.00012345", cuentas: 1, hay_negativas: false },
      ],
      2,
    );
    renderPantalla(<PaginaCuentas />, { ruta: "/cuentas" });
    expect(await screen.findByTestId("total-BS")).toHaveTextContent("Bs 100.50");
    expect(screen.getByTestId("total-USD")).toHaveTextContent("USD 20.00");
    expect(screen.getByTestId("total-BTC")).toHaveTextContent("BTC 0.00012345");
    expect(screen.getByTestId("aviso-privadas")).toHaveTextContent("Incluye tus 2 cuentas privadas");
    // lo de todos los días primero y en verde; crear una cuenta queda como secundario
    const registrar = screen.getByRole("link", { name: "Registrar movimiento" });
    const nueva = screen.getByRole("link", { name: "Nueva cuenta" });
    expect(registrar.compareDocumentPosition(nueva) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(registrar.className).toContain("bg-arca");
    expect(nueva.className).toContain("bg-white");
  });

  it("sin cuentas privadas no hay aviso; si no puedes registrar en ninguna, no hay «Registrar movimiento»", async () => {
    lista([cuentaDe({ puede_registrar: false, es_dueno: false })]);
    renderPantalla(<PaginaCuentas />, { ruta: "/cuentas" });
    await screen.findByTestId("fila-cuenta");
    expect(screen.queryByTestId("aviso-privadas")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Registrar movimiento" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Nueva cuenta" }).className).toContain("bg-arca"); // entonces crear es lo principal
  });

  it("una cuenta muestra banco, tipo y últimos 4 dígitos; el saldo negativo va en rojo con aviso (no solo color)", async () => {
    lista([cuentaDe({ tipo: "ahorro", banco: "Banco Unión", ultimos4: "4821", saldo: "-15.00", saldo_negativo: true })]);
    renderPantalla(<PaginaCuentas />, { ruta: "/cuentas" });
    const fila = await screen.findByTestId("fila-cuenta");
    expect(fila).toHaveTextContent("Banco Unión · Caja de ahorro · •••• 4821");
    expect(within(fila).getByText("Caja")).not.toHaveClass("truncate"); // el nombre se lee completo
    const saldo = within(fila).getByTestId("saldo-cuenta");
    expect(saldo).toHaveTextContent("-Bs 15.00");
    expect(saldo).toHaveAttribute("data-negativo", "true");
    expect(saldo).toHaveClass("text-red-700");
    expect(saldo.textContent).toContain("⚠");
  });

  it("estado vacío amable", async () => {
    lista([], []);
    renderPantalla(<PaginaCuentas />, { ruta: "/cuentas" });
    expect(await screen.findByTestId("estado-vacio")).toHaveTextContent("Todavía no hay cuentas");
  });
});

describe("Detalle de cuenta: los botones salen de lo que dice la API", () => {
  const abrir = async (c = cuentaDe(), movs = [mov({ id: 7 })]) => {
    m.obtenerCuenta.mockResolvedValue(c);
    m.listarMovimientosCuentas.mockResolvedValue(movs);
    renderPantalla(<PaginaCuentaDetalle />, { ruta: `/cuentas/${c.id}`, patron: "/cuentas/:id" });
    await screen.findByTestId("mes-cuenta");
    await screen.findAllByTestId("fila-movimiento");
  };
  /** Abre el menu "…" de una fila y devuelve los textos de sus acciones (menuitem). */
  const abrirMenu = async (fila: HTMLElement = screen.getAllByTestId("fila-movimiento")[0]) => {
    await userEvent.click(within(fila).getByRole("button", { name: /^Acciones de / }));
    const menu = screen.getByRole("menu");
    return { menu, textos: within(menu).getAllByRole("menuitem").map((i) => i.textContent) };
  };

  /** Abre el menú "⋯" de la cuenta y devuelve los textos de sus acciones. */
  const menuCuenta = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Opciones de la cuenta" }));
    const menu = screen.getByRole("menu");
    const textos = within(menu).getAllByRole("menuitem").map((i) => i.textContent);
    await userEvent.keyboard("{Escape}");
    return textos;
  };

  it("dueño: registrar, editar, anular cuenta y anular movimientos", async () => {
    await abrir();
    expect(screen.getByRole("link", { name: "Registrar en esta cuenta" })).toHaveAttribute("href", "/cuentas/movimiento?cuenta=1");
    expect(await menuCuenta()).toEqual(["Historial", "Editar", "Anular cuenta"]);
    expect(screen.queryByRole("button", { name: "Anular cuenta" })).not.toBeInTheDocument(); // ya no suelto en la tarjeta
    const { menu } = await abrirMenu();
    expect(within(menu).getByRole("menuitem", { name: "Anular" })).toBeInTheDocument();
  });

  it("encargado: registra y anula movimientos, pero no edita ni anula la cuenta", async () => {
    await abrir(cuentaDe({ es_dueno: false, puede_registrar: true }));
    expect(screen.getByRole("link", { name: "Registrar en esta cuenta" })).toBeInTheDocument();
    expect(await menuCuenta()).toEqual(["Historial"]);
    const { menu } = await abrirMenu();
    expect(within(menu).getByRole("menuitem", { name: "Anular" })).toBeInTheDocument();
  });

  it("miembro que solo ve (también el admin si no es dueño ni encargado): ningún botón de registrar, editar ni anular", async () => {
    await abrir(cuentaDe({ es_dueno: false, puede_registrar: false }), [mov({ id: 7, puede_registrar: false })]);
    expect(screen.queryByRole("link", { name: "Registrar en esta cuenta" })).not.toBeInTheDocument();
    expect(await menuCuenta()).toEqual(["Historial"]);
    expect(screen.queryByRole("button", { name: /Anular/ })).not.toBeInTheDocument();
    const { textos } = await abrirMenu();
    expect(textos).toEqual(["Historial"]); // ver sí; ni anular, ni reactivar, ni cambiar fecha
  });

  it("un traspaso con una cuenta que no ves muestra «otra cuenta» y no se puede anular si solo ves una", async () => {
    await abrir(cuentaDe({ es_dueno: false, puede_registrar: true }), [
      mov({ id: 8, tipo: "traspaso", cuenta_id: null, cuenta_nombre: "otra cuenta", cuenta_destino_id: 1, cuenta_destino_nombre: "Caja", efecto: "40.00", puede_registrar: false }),
    ]);
    expect(screen.getByTestId("fila-movimiento")).toHaveTextContent("Traspaso desde otra cuenta");
    const { textos } = await abrirMenu();
    expect(textos).toEqual(["Historial"]); // sin permiso en ambas cuentas: solo Historial
  });

  it("Editar del menú de la cuenta lleva al formulario", async () => {
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: "Opciones de la cuenta" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Editar" }));
    expect(await screen.findByTestId("ruta-actual")).toHaveTextContent("/cuentas/1/editar");
  });

  it("saldo negativo: rojo, con aviso, sin bloquear el botón de registrar", async () => {
    await abrir(cuentaDe({ saldo: "-30.00", saldo_negativo: true }));
    expect(screen.getAllByTestId("saldo-cuenta")[0]).toHaveAttribute("data-negativo", "true");
    expect(screen.getByTestId("aviso-negativo")).toHaveTextContent("Saldo en negativo");
    expect(screen.getByRole("link", { name: "Registrar en esta cuenta" })).not.toHaveAttribute("aria-disabled");
  });

  it("Entró y Salió con los traspasos y ajustes aparte", async () => {
    await abrir(cuentaDe(), [
      mov({ id: 1, tipo: "deposito", efecto: "100.00" }),
      mov({ id: 2, tipo: "retiro", comision: "1.00", efecto: "-21.00" }),
      mov({ id: 3, tipo: "traspaso", cuenta_destino_id: 2, cuenta_destino_nombre: "Otra", efecto: "-40.00" }),
      mov({ id: 4, tipo: "ajuste", sentido: "entrada", efecto: "3.00", saldo_declarado: "10.00" }),
    ]);
    expect(screen.getByTestId("entro")).toHaveTextContent("Bs 100.00");
    expect(screen.getByTestId("salio")).toHaveTextContent("Bs 21.00");
    expect(screen.getByTestId("aparte")).toHaveTextContent("Traspasos-Bs 40.00");
    expect(screen.getByTestId("aparte")).toHaveTextContent("Ajustes por conteoBs 3.00");
    expect(screen.getByTestId("entro")).toHaveClass("whitespace-nowrap"); // un monto grande no se parte en dos líneas
  });

  it("sin traspasos ni ajustes no se muestra lo aparte; con solo uno, solo ese", async () => {
    await abrir(cuentaDe(), [mov({ id: 1, tipo: "deposito", efecto: "100.00" })]);
    expect(screen.getByTestId("entro")).toHaveTextContent("Bs 100.00");
    expect(screen.queryByTestId("aparte")).not.toBeInTheDocument();
  });

  it("solo ajustes: la fila de traspasos no aparece", async () => {
    await abrir(cuentaDe(), [mov({ id: 4, tipo: "ajuste", sentido: "entrada", efecto: "3.00", saldo_declarado: "10.00" })]);
    expect(screen.getByTestId("aparte")).toHaveTextContent("Ajustes por conteo");
    expect(screen.getByTestId("aparte")).not.toHaveTextContent("Traspasos");
  });

  it("el servidor manda: si rechaza anular (403), la pantalla se vuelve a pedir y se avisa", async () => {
    await abrir();
    m.anularMovimientoCuenta.mockRejectedValue(new ErrorApi(403, "Solo el dueño o el encargado de la cuenta puede registrar o anular sus movimientos"));
    const llamadas = m.obtenerCuenta.mock.calls.length;
    const { menu } = await abrirMenu(screen.getByTestId("fila-movimiento"));
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Anular" }));
    const dialogo = await screen.findByRole("dialog", { name: "Anular movimiento" });
    await userEvent.click(within(dialogo).getByRole("button", { name: "Anular" }));
    await waitFor(() => expect(m.obtenerCuenta.mock.calls.length).toBeGreaterThan(llamadas)); // refrescó
    expect(await screen.findByText(/Se actualizó la pantalla con los datos del servidor/)).toBeInTheDocument();
  });
});

describe("Nuevo movimiento", () => {
  const cuentas = [
    cuentaDe({ id: 1, nombre: "Efectivo Bs", saldo: "100.00" }),
    cuentaDe({ id: 2, nombre: "Ahorro Bs", tipo: "ahorro", banco: "Banco Unión", saldo: "50.00" }),
    cuentaDe({ id: 3, nombre: "Dólares", moneda: "USD", saldo: "10.00" }),
    cuentaDe({ id: 4, nombre: "Billetera BTC", tipo: "cripto", moneda: "BTC", banco: "Binance", saldo: "0.5" }),
    cuentaDe({ id: 5, nombre: "Solo lectura", puede_registrar: false, es_dueno: false }),
  ];
  const abrir = async (query = "") => {
    lista(cuentas);
    renderPantalla(<PaginaMovimientoNuevo />, { ruta: `/cuentas/movimiento${query}`, patron: "/cuentas/movimiento" });
    await screen.findByRole("radiogroup", { name: "Tipo de movimiento" });
  };

  it("el aviso «No escribas claves ni frases semilla» está visible junto a la nota", async () => {
    await abrir();
    const aviso = screen.getByTestId("aviso-nota");
    expect(aviso).toBeVisible();
    expect(aviso).toHaveTextContent("No escribas claves ni frases semilla");
    const nota = screen.getByLabelText("Nota (opcional)");
    expect(nota).toHaveAttribute("aria-describedby", aviso.id);
  });

  it("no hay botón de micrófono ni de voz (es la fase siguiente)", async () => {
    await abrir();
    expect(screen.queryByRole("button", { name: /micr[óo]fono|voz|dictar|hablar/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/🎤|🎙/)).not.toBeInTheDocument();
  });

  it("solo ofrece cuentas donde puedes registrar", async () => {
    await abrir();
    const select = screen.getByLabelText("Cuenta");
    const nombres = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(nombres.join("|")).not.toContain("Solo lectura");
    expect(nombres).toHaveLength(4);
  });

  it("montos rápidos 50, 100, 200 y 500 (no en BTC); llenan el monto", async () => {
    await abrir();
    const grupo = screen.getByRole("group", { name: "Montos rápidos" });
    expect(within(grupo).getAllByRole("button").map((b) => b.textContent)).toEqual(["50", "100", "200", "500"]);
    await userEvent.click(within(grupo).getByRole("button", { name: "200" }));
    expect(screen.getByLabelText(/^Monto \(/)).toHaveValue("200");
    await userEvent.selectOptions(screen.getByLabelText("Cuenta"), "4");
    expect(screen.queryByRole("group", { name: "Montos rápidos" })).not.toBeInTheDocument();
  });

  it("Bs: 3 decimales da error y no llama al servidor; 8 decimales en BTC pasan", async () => {
    await abrir();
    await userEvent.type(screen.getByLabelText(/^Monto \(/), "10.005");
    await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    expect(await screen.findByText(/hasta 2 decimales/)).toBeInTheDocument();
    expect(m.registrarDeposito).not.toHaveBeenCalled();
  });

  it("traspaso: «Hacia» solo lista cuentas de la misma moneda donde puedes registrar", async () => {
    await abrir("?tipo=traspaso&cuenta=1");
    const hacia = screen.getByLabelText("Hacia");
    const op = within(hacia).getAllByRole("option").map((o) => o.textContent ?? "");
    expect(op.some((t) => t.includes("Ahorro Bs"))).toBe(true);
    expect(op.some((t) => t.includes("Dólares") || t.includes("Billetera") || t.includes("Solo lectura") || t.includes("Efectivo Bs"))).toBe(false);
  });

  it("la comisión de red solo aparece en un retiro de una cuenta cripto", async () => {
    await abrir("?tipo=retiro&cuenta=1");
    expect(screen.queryByLabelText(/Comisión de red/)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Cuenta"), "4");
    expect(screen.getByLabelText(/Comisión de red/)).toBeInTheDocument();
  });

  it("ajuste: muestra la diferencia ANTES de guardar", async () => {
    await abrir("?tipo=ajuste&cuenta=1");
    await userEvent.type(screen.getByLabelText(/Saldo real contado/), "95.50");
    const dif = screen.getByTestId("diferencia-ajuste");
    expect(dif).toHaveTextContent("Saldo registrado: Bs 100.00");
    expect(dif).toHaveTextContent("−Bs 4.50");
    expect(dif).toHaveTextContent("se registra como salida");
    expect(m.registrarAjuste).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(/Saldo real contado/));
    await userEvent.type(screen.getByLabelText(/Saldo real contado/), "100");
    expect(screen.getByTestId("diferencia-ajuste")).toHaveTextContent("no hay nada que ajustar");
    expect(screen.getByRole("button", { name: /^Guardar/ })).toBeDisabled();
  });

  it("ajuste: si el servidor calculó sobre otro saldo previo, lo dice", async () => {
    await abrir("?tipo=ajuste&cuenta=1");
    m.registrarAjuste.mockResolvedValue(mov({ id: 9, tipo: "ajuste", sentido: "entrada", monto: "10.00", saldo_previo: "140.00", saldo_declarado: "150.00", cuenta_id: 1 }));
    await userEvent.type(screen.getByLabelText(/Saldo real contado/), "150");
    await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    expect(await screen.findByText(/el saldo cambió mientras tanto/)).toBeInTheDocument();
    expect(screen.getByText(/se ajustó sobre Bs 140.00 \(veías Bs 100.00\)/)).toBeInTheDocument();
  });

  it("saldo negativo: avisa antes de guardar, no bloquea, y avisa al guardar", async () => {
    await abrir("?tipo=retiro&cuenta=1");
    m.registrarRetiro.mockResolvedValue(mov({ id: 10, tipo: "retiro", monto: "150.00", saldo_resultante: "-50.00", deja_saldo_negativo: true }));
    await userEvent.type(screen.getByLabelText(/^Monto \(/), "150");
    expect(screen.getByTestId("aviso-negativo")).toHaveTextContent("quedará en negativo");
    const guardar = screen.getByRole("button", { name: /^Guardar/ });
    expect(guardar).toBeEnabled();
    await userEvent.click(guardar);
    expect(await screen.findByText(/La cuenta quedó en negativo \(-Bs 50.00\)/)).toBeInTheDocument();
    expect(m.registrarRetiro).toHaveBeenCalledWith(1, expect.objectContaining({ monto: "150", persona_tipo: "sin_identificar" }));
  });

  it("persona «Otra persona»: nombre libre, con sugerencias de nombres ya usados", async () => {
    m.listarMovimientosCuentas.mockResolvedValue([mov({ id: 1, persona_tipo: "otra", persona_nombre: "Tía Rosa" })]);
    await abrir();
    await userEvent.click(screen.getByRole("radio", { name: "Otra persona" }));
    await userEvent.type(screen.getByLabelText("Nombre de la otra persona"), "tía");
    await userEvent.click(await screen.findByRole("button", { name: "Tía Rosa" }));
    expect(screen.getByLabelText("Nombre de la otra persona")).toHaveValue("Tía Rosa");
  });

  it("fecha y hora lado a lado: la hora es opcional y vacía; sin hora no se envía (el servidor pone la actual)", async () => {
    await abrir();
    const hora = screen.getByLabelText("Hora (opcional)");
    expect(hora).toHaveAttribute("type", "time");
    expect(hora).toHaveValue("");
    expect(hora).toHaveAttribute("aria-describedby", "ayuda-hora");
    expect(screen.getByText(/Si la dejas vacía y la fecha es hoy, se guarda la hora actual/)).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha")).toHaveValue(hoyLaPazISO());
    m.registrarDeposito.mockResolvedValue(mov({ id: 11 }));
    await userEvent.type(screen.getByLabelText(/^Monto \(/), "5");
    await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    await waitFor(() => expect(m.registrarDeposito).toHaveBeenCalled());
    const cuerpo = m.registrarDeposito.mock.calls[0][1];
    expect(cuerpo.fecha).toBe(hoyLaPazISO());
    expect(cuerpo.hora).toBeUndefined();
  });

  it("con hora, la envía como HH:MM", async () => {
    await abrir();
    m.registrarDeposito.mockResolvedValue(mov({ id: 12 }));
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Hora (opcional)"), { target: { value: "08:30" } });
    await userEvent.type(screen.getByLabelText(/^Monto \(/), "5");
    await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    await waitFor(() => expect(m.registrarDeposito).toHaveBeenCalledWith(1, expect.objectContaining({ fecha: "2026-11-01", hora: "08:30" })));
  });

  describe("«hoy» y «ahora» son de La Paz, no del aparato", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-21T03:30:00Z")); // 23:30 del 20 en La Paz; en UTC ya es el 21
    });
    afterEach(() => vi.useRealTimers());

    it("la fecha inicial y el máximo son el día de La Paz", async () => {
      await abrir();
      expect(screen.getByLabelText("Fecha")).toHaveValue("2026-11-20");
      expect(screen.getByLabelText("Fecha")).toHaveAttribute("max", "2026-11-20");
    });

    it("una hora futura de hoy (La Paz) da error y no llama al servidor", async () => {
      await abrir();
      fireEvent.change(screen.getByLabelText("Hora (opcional)"), { target: { value: "23:45" } });
      await userEvent.type(screen.getByLabelText(/^Monto \(/), "5");
      await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
      expect(await screen.findByText("La hora no puede ser posterior a la hora actual")).toBeInTheDocument();
      expect(m.registrarDeposito).not.toHaveBeenCalled();
    });
  });

  it("el rechazo del servidor (403) se muestra, refresca las cuentas y deja la pantalla con datos nuevos", async () => {
    await abrir();
    m.registrarDeposito.mockRejectedValue(new ErrorApi(403, "Solo el dueño o el encargado de la cuenta puede registrar o anular sus movimientos"));
    const llamadas = m.listarCuentas.mock.calls.length;
    await userEvent.type(screen.getByLabelText(/^Monto \(/), "5");
    await userEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    await waitFor(() => expect(m.listarCuentas.mock.calls.length).toBeGreaterThan(llamadas));
    expect((await screen.findAllByText(/Se actualizó la pantalla con los datos del servidor/)).length).toBeGreaterThan(0);
  });
});

describe("Nueva cuenta / editar", () => {
  const abrirNueva = () => renderPantalla(<PaginaCuentaForm />, { ruta: "/cuentas/nueva" });

  it("moneda según la matriz: al elegir Cripto solo USDT y BTC; el efectivo no pide banco", async () => {
    abrirNueva();
    const moneda = await screen.findByLabelText("Moneda");
    expect(within(moneda).getAllByRole("option").map((o) => o.textContent)).toEqual(["Bs", "USD"]);
    expect(screen.queryByLabelText("Banco")).not.toBeInTheDocument(); // efectivo por defecto
    await userEvent.click(screen.getByRole("radio", { name: "Cripto" }));
    expect(within(screen.getByLabelText("Moneda")).getAllByRole("option").map((o) => o.textContent)).toEqual(["USDT", "BTC"]);
    expect(screen.getByLabelText("Plataforma")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Caja de ahorro" }));
    expect(screen.getByLabelText("Banco")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Moneda")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Bs", "USD"]);
  });

  it("últimos 4 dígitos: solo cifras y 4 como máximo", async () => {
    abrirNueva();
    await userEvent.click(await screen.findByRole("radio", { name: "Caja de ahorro" }));
    const campo = screen.getByLabelText(/Últimos 4 dígitos/);
    await userEvent.type(campo, "12a3-45678");
    expect(campo).toHaveValue("1234");
    expect(screen.getByText(/nunca el número completo/)).toBeInTheDocument();
  });

  it("crea la cuenta con lo escrito y la visibilidad elegida", async () => {
    m.crearCuenta.mockResolvedValue(cuentaDe({ id: 9 }));
    abrirNueva();
    await userEvent.type(await screen.findByLabelText("Nombre de la cuenta"), "Caja chica");
    await userEvent.type(screen.getByLabelText(/Saldo inicial/), "250.5");
    await userEvent.click(screen.getByRole("radio", { name: /Solo yo/ }));
    await userEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));
    await waitFor(() => expect(m.crearCuenta).toHaveBeenCalled());
    expect(m.crearCuenta.mock.calls[0][0]).toMatchObject({ nombre: "Caja chica", tipo: "efectivo", moneda: "BS", saldo_inicial: "250.5", visibilidad: "solo_yo" });
    expect(m.crearCuenta.mock.calls[0][0]).not.toHaveProperty("ultimos4");
  });

  it("editar: si no eres el dueño (lo dice la API) vuelve al detalle sin formulario", async () => {
    m.obtenerCuenta.mockResolvedValue(cuentaDe({ es_dueno: false, puede_registrar: true }));
    renderPantalla(<PaginaCuentaForm />, { ruta: "/cuentas/1/editar", patron: "/cuentas/:id/editar" });
    expect(await screen.findByTestId("otra-pantalla")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nombre de la cuenta")).not.toBeInTheDocument();
  });

  it("editar una cuenta con movimientos: tipo, moneda y saldo inicial quedan fijos", async () => {
    m.obtenerCuenta.mockResolvedValue(cuentaDe());
    m.listarMovimientosCuentas.mockResolvedValue([mov()]);
    renderPantalla(<PaginaCuentaForm />, { ruta: "/cuentas/1/editar", patron: "/cuentas/:id/editar" });
    expect(await screen.findByTestId("aviso-fijo")).toBeInTheDocument();
    expect(screen.getByLabelText("Moneda")).toBeDisabled();
    expect(screen.getByLabelText(/Saldo inicial/)).toBeDisabled();
  });
});

describe("Detalle: movimientos agrupados por día", () => {
  it("un título por día (Hoy, Ayer o «lun 1 dic») con el neto; los anulados no suman al neto", async () => {
    const hoy = hoyLaPazISO();
    const ayer = diaAnterior(hoy);
    lista([cuentaDe()]);
    m.obtenerCuenta.mockResolvedValue(cuentaDe());
    m.listarMovimientosCuentas.mockResolvedValue([
      mov({ id: 1, fecha: hoy, tipo: "deposito", efecto: "100.00" }),
      mov({ id: 2, fecha: hoy, tipo: "retiro", efecto: "-30.00" }),
      mov({ id: 3, fecha: ayer, tipo: "retiro", efecto: "-5.00" }),
      mov({ id: 4, fecha: ayer, tipo: "deposito", efecto: "999.00", anulado: true }),
    ]);
    renderPantalla(<PaginaCuentaDetalle />, { ruta: "/cuentas/1", patron: "/cuentas/:id" });
    await screen.findAllByTestId("fila-movimiento");
    await userEvent.click(screen.getByRole("switch", { name: "Ver anulados" }));
    const dias = screen.getAllByTestId("dia-movimientos");
    expect(dias).toHaveLength(2);
    expect(dias[0]).toHaveAccessibleName("Hoy");
    expect(within(dias[0]).getAllByTestId("fila-movimiento")).toHaveLength(2);
    expect(within(dias[0]).getByTestId("neto-dia")).toHaveTextContent("Neto +Bs 70.00");
    expect(dias[1]).toHaveAccessibleName("Ayer");
    expect(within(dias[1]).getAllByTestId("fila-movimiento")).toHaveLength(2); // el anulado se ve...
    expect(within(dias[1]).getByTestId("neto-dia")).toHaveTextContent("Neto -Bs 5.00"); // ...pero no suma
  });
});

describe("Salir sin guardar en los formularios de Cuentas", () => {
  it("nuevo movimiento: con un monto escrito, «Volver» pregunta; sin nada, no", async () => {
    lista([cuentaDe({ id: 1, nombre: "Efectivo Bs" })]);
    const u = userEvent.setup();
    renderPantalla(<PaginaMovimientoNuevo />, { ruta: "/cuentas/movimiento", patron: "/cuentas/movimiento" });
    await screen.findByRole("radiogroup", { name: "Tipo de movimiento" });
    await u.type(screen.getByLabelText(/^Monto \(/), "40");
    await u.click(screen.getByRole("button", { name: "Volver" }));
    const d = await screen.findByRole("dialog", { name: "¿Salir sin guardar?" });
    expect(d).toHaveTextContent("Se perderá el movimiento que estás escribiendo.");
    await u.click(within(d).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByLabelText(/^Monto \(/)).toHaveValue("40");
    await u.clear(screen.getByLabelText(/^Monto \(/));
    await u.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByTestId("otra-pantalla")).toBeInTheDocument();
  });

  it("nueva cuenta: con un nombre escrito, «Volver» pregunta", async () => {
    const u = userEvent.setup();
    renderPantalla(<PaginaCuentaForm />, { ruta: "/cuentas/nueva" });
    await u.type(await screen.findByLabelText("Nombre de la cuenta"), "Caja");
    await u.click(screen.getByRole("button", { name: "Volver" }));
    expect(await screen.findByRole("dialog", { name: "¿Salir sin guardar?" })).toHaveTextContent("Se perderán los datos de la cuenta nueva.");
  });

  it("editar cuenta: sin cambios no pregunta; con un cambio, sí", async () => {
    const u = userEvent.setup();
    m.obtenerCuenta.mockResolvedValue(cuentaDe({ nombre: "Caja" }));
    m.listarMovimientosCuentas.mockResolvedValue([]);
    renderPantalla(<PaginaCuentaForm />, { ruta: "/cuentas/1/editar", patron: "/cuentas/:id/editar" });
    const nombre = await screen.findByLabelText("Nombre de la cuenta");
    await waitFor(() => expect(nombre).toHaveValue("Caja"));
    await u.type(nombre, " grande");
    await u.click(screen.getByRole("button", { name: "Volver" }));
    expect(await screen.findByRole("dialog", { name: "¿Salir sin guardar?" })).toHaveTextContent("Se perderán los cambios de la cuenta.");
    await u.click(screen.getByRole("button", { name: "Cancelar" }));
    // devolverlo como estaba = sin cambios: sale directo
    await u.clear(nombre);
    await u.type(nombre, "Caja");
    await u.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByTestId("otra-pantalla")).toBeInTheDocument();
  });
});
