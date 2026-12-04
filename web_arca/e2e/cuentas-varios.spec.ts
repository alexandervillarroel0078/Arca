// Cuentas: registrar VARIOS movimientos de una cuenta en una sola carga (todo o nada) desde la pantalla.
import type { APIRequestContext } from "@playwright/test";
import { join } from "node:path";
import { API, crearAdmin, entrarRapido, expect, irAOpcionFamilia, nav, sinDesborde, test, type Sesion } from "./ayudas";

async function cuentaApi(request: APIRequestContext, s: Sesion, datos: Record<string, unknown> = {}) {
  const r = await request.post(`${API}/cuentas`, {
    headers: s.headers, data: { nombre: "Caja", tipo: "efectivo", moneda: "BS", saldo_inicial: "0", ...datos },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as { id: number };
}

test.describe("Cuentas: registrar varios", () => {
  test("tres movimientos en una carga: el saldo cambia una sola vez y quedan sueltos en la lista", async ({ page, request }) => {
    const ana = await crearAdmin(request);
    await cuentaApi(request, ana, { nombre: "Billetera", saldo_inicial: "100" });
    await cuentaApi(request, ana, { nombre: "Alcancía" });
    await entrarRapido(page, ana);

    await irAOpcionFamilia(page, "Cuentas");
    await page.getByTestId("fila-cuenta").filter({ hasText: "Billetera" }).click();
    await expect(page.getByRole("heading", { name: "Billetera", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Varios" }).click();
    await expect(page.getByRole("heading", { name: "Registrar varios" })).toBeVisible();

    await page.getByLabel("Monto del movimiento 1").fill("50");
    await page.getByLabel("Nota del movimiento 1").fill("venta");
    await page.getByRole("button", { name: "+ Agregar movimiento" }).click();
    await page.getByRole("radiogroup", { name: "Tipo del movimiento 2" }).getByRole("radio", { name: "Retiro" }).click();
    await page.getByLabel("Monto del movimiento 2").fill("30");
    await page.getByRole("button", { name: "+ Agregar movimiento" }).click();
    await page.getByRole("radiogroup", { name: "Tipo del movimiento 3" }).getByRole("radio", { name: "Traspaso" }).click();
    await page.getByLabel("Monto del movimiento 3").fill("20");
    await page.getByLabel("Destino del movimiento 3").selectOption({ label: "Alcancía" });
    await expect(page.getByTestId("saldo-despues")).toHaveText("Bs 100.00");
    await sinDesborde(page);

    await page.getByRole("button", { name: "Guardar 3 movimientos" }).click();
    await expect(page.getByText("3 movimientos registrados")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Billetera", exact: true })).toBeVisible();
    await expect(page.getByTestId("saldo-cuenta").first()).toHaveText("Bs 100.00");
    await expect(page.getByTestId("movimientos-del-mes").getByTestId("fila-movimiento")).toHaveCount(3);
    await expect(page.getByTestId("dia-movimientos")).toHaveCount(1); // los tres son de hoy: un solo día
    await expect(page.getByTestId("neto-dia")).toHaveText("Neto Bs 0.00"); // +50 −30 −20
  });

  test("una fila inválida para el servidor: no se guarda nada y se marca la fila", async ({ page, request }) => {
    const ana = await crearAdmin(request);
    const caja = await cuentaApi(request, ana, { nombre: "Caja chica", saldo_inicial: "10" });
    const vieja = await cuentaApi(request, ana, { nombre: "Vieja" });
    await entrarRapido(page, ana);
    await page.goto(`/cuentas/${caja.id}/varios`);
    await page.getByLabel("Monto del movimiento 1").fill("5");
    await page.getByRole("button", { name: "+ Agregar movimiento" }).click();
    await page.getByRole("radiogroup", { name: "Tipo del movimiento 2" }).getByRole("radio", { name: "Traspaso" }).click();
    await page.getByLabel("Monto del movimiento 2").fill("1");
    await page.getByLabel("Destino del movimiento 2").selectOption({ label: "Vieja" });
    // mientras tanto, alguien anula la cuenta destino
    const r = await request.post(`${API}/cuentas/${vieja.id}/anular`, { headers: ana.headers, data: {} });
    expect(r.status()).toBe(200);

    await page.getByRole("button", { name: "Guardar 2 movimientos" }).click();
    await expect(page.getByText("No se guardó nada: 1 fila tiene errores").first()).toBeVisible();
    await expect(page.getByTestId("fila-varios").nth(1)).toContainText("anulada");
    const movs = await request.get(`${API}/cuentas/${caja.id}/movimientos`, { headers: ana.headers });
    expect(await movs.json()).toEqual([]);
  });

  test("lista compacta, resumen junto al botón y salir sin guardar pregunta", async ({ page, request }) => {
    const ana = await crearAdmin(request);
    const caja = await cuentaApi(request, ana, { nombre: "Caja de la casa", saldo_inicial: "1000" });
    await entrarRapido(page, ana);
    await page.goto(`/cuentas/${caja.id}/varios`);

    // se carga con el teclado: Enter pasa del monto a la nota y de la nota a una fila nueva
    await page.getByLabel("Monto del movimiento 1").fill("500");
    await page.getByLabel("Monto del movimiento 1").press("Enter");
    await page.getByLabel("Nota del movimiento 1").fill("Sueldo");
    await page.getByLabel("Nota del movimiento 1").press("Enter");
    await page.getByRole("radiogroup", { name: "Tipo del movimiento 2" }).getByRole("radio", { name: "Retiro" }).click();
    await page.getByLabel("Monto del movimiento 2").fill("120");
    await page.getByLabel("Monto del movimiento 2").press("Enter");
    await page.getByLabel("Nota del movimiento 2").fill("Mercado del mes con la familia");
    await page.getByLabel("Nota del movimiento 2").press("Enter");
    await page.getByRole("radiogroup", { name: "Tipo del movimiento 3" }).getByRole("radio", { name: "Retiro" }).click();
    await page.getByLabel("Monto del movimiento 3").fill("80");

    await expect(page.getByTestId("fila-varios")).toHaveCount(3);
    await expect(page.getByRole("button", { name: /^Movimiento 1: Depósito \+Bs 500\.00, Hoy, Sueldo/ })).toBeVisible();
    await expect(page.getByTestId("resumen-varios")).toContainText("+Bs 500.00");
    await expect(page.getByTestId("resumen-varios")).toContainText("−Bs 200.00");
    await expect(page.getByTestId("saldo-despues")).toHaveText("Bs 1,300.00");
    await sinDesborde(page);
    await page.screenshot({ path: join(process.cwd(), "capturas", "40-cuentas-varios-compacto-360.png") });

    // la barra de abajo pregunta antes de salir; Cancelar deja todo como estaba
    await nav(page, "Inicio").click();
    const dialogo = page.getByRole("dialog", { name: "¿Salir sin guardar?" });
    await expect(dialogo).toContainText("3 movimientos sin guardar");
    await dialogo.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByLabel("Monto del movimiento 3")).toHaveValue("80");
    await nav(page, "Inicio").click();
    await page.getByRole("dialog", { name: "¿Salir sin guardar?" }).getByRole("button", { name: "Confirmar" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
