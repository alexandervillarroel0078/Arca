// Cuentas: registrar VARIOS movimientos de una cuenta en una sola carga (todo o nada) desde la pantalla.
import type { APIRequestContext } from "@playwright/test";
import { API, crearAdmin, entrarRapido, expect, irAOpcionFamilia, sinDesborde, test, type Sesion } from "./ayudas";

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
    await expect(page.getByRole("list", { name: "Movimientos del mes" }).getByRole("listitem")).toHaveCount(3);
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
});
