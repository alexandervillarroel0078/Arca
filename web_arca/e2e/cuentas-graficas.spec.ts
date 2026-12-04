// Cuentas: gráficas en el detalle (saldo al cierre y entró/salió por día, semana, mes o año), detrás de «Ver gráficas».
import type { APIRequestContext } from "@playwright/test";
import { API, crearAdmin, entrarRapido, expect, sinDesborde, test, type Sesion } from "./ayudas";

async function cuentaApi(request: APIRequestContext, s: Sesion, datos: Record<string, unknown> = {}) {
  const r = await request.post(`${API}/cuentas`, {
    headers: s.headers, data: { nombre: "Caja", tipo: "efectivo", moneda: "BS", saldo_inicial: "0", ...datos },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as { id: number };
}
async function movApi(request: APIRequestContext, s: Sesion, cuenta: number, que: string, data: Record<string, unknown>) {
  const r = await request.post(`${API}/cuentas/${cuenta}/${que}`, { headers: s.headers, data });
  expect(r.status(), await r.text()).toBe(201);
}

/** Día 10 del mes anterior (fecha local del aparato de pruebas; basta para caer en ese mes). */
function diaMesAnterior(): string {
  const d = new Date();
  const a = new Date(d.getFullYear(), d.getMonth() - 1, 10);
  return `${a.getFullYear()}-${String(a.getMonth() + 1).padStart(2, "0")}-10`;
}

test.describe("Cuentas: gráficas", () => {
  test("ver gráficas, cambiar meses y tocar un mes lleva a sus movimientos", async ({ page, request }) => {
    const ana = await crearAdmin(request);
    const c = await cuentaApi(request, ana, { nombre: "Ahorros", saldo_inicial: "100" });
    await movApi(request, ana, c.id, "retiros", { monto: "150", fecha: diaMesAnterior(), nota: "mes pasado" });
    await movApi(request, ana, c.id, "depositos", { monto: "80" });
    await entrarRapido(page, ana);
    await page.goto(`/cuentas/${c.id}`);
    await expect(page.getByRole("heading", { name: "Ahorros", exact: true })).toBeVisible();

    await expect(page.getByTestId("graficas-cuenta")).toHaveCount(0);
    await page.getByRole("button", { name: /Ver gráficas/ }).click();
    await expect(page.getByTestId("saldo-ultimo")).toHaveText("Bs 30.00");
    await expect(page.getByTestId("meses-negativos")).toContainText("Cerró en negativo");
    const filas = page.getByTestId("barra-mes-cuenta");
    await expect(filas).toHaveCount(2);
    await expect(filas.first()).toContainText("Entró Bs 80.00 · Salió Bs 0.00");
    await expect(filas.nth(1)).toContainText("Salió Bs 150.00");
    await sinDesborde(page);

    await page.getByRole("radio", { name: "12 meses" }).click();
    await expect(page.getByRole("radio", { name: "12 meses" })).toHaveAttribute("aria-checked", "true");
    await expect(filas).toHaveCount(2); // la cuenta no tiene meses más viejos

    // tocar el mes pasado muestra sus movimientos abajo
    await filas.nth(1).getByRole("button").click();
    await expect(page.getByTestId("movimientos-del-mes")).toContainText("mes pasado");
  });

  test("agrupar por semana, día y año", async ({ page, request }) => {
    const ana = await crearAdmin(request);
    const c = await cuentaApi(request, ana, { nombre: "Ahorros", saldo_inicial: "100" });
    await movApi(request, ana, c.id, "retiros", { monto: "150", fecha: diaMesAnterior(), nota: "mes pasado" });
    await movApi(request, ana, c.id, "depositos", { monto: "80" });
    await entrarRapido(page, ana);
    await page.goto(`/cuentas/${c.id}`);
    await page.getByRole("button", { name: /Ver gráficas/ }).click();
    const agrupar = page.getByRole("radiogroup", { name: "Agrupar por" });

    // semana: 4 semanas de lunes a domingo; la de hoy tiene el depósito
    await agrupar.getByRole("radio", { name: "Semana" }).click();
    await expect(page.getByRole("heading", { name: "Saldo al cierre de cada semana" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "4 semanas" })).toHaveAttribute("aria-checked", "true");
    const filas = page.getByTestId("barra-mes-cuenta");
    await expect(filas.first()).toContainText("Entró Bs 80.00");
    await expect(page.getByTestId("saldo-ultimo")).toHaveText("Bs 30.00");
    await sinDesborde(page);

    // día: columnas, la de hoy elegida con sus cifras
    await agrupar.getByRole("radio", { name: "Día" }).click();
    const dias = page.getByTestId("barra-dia-cuenta");
    await expect(dias.last()).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("dia-visto")).toContainText("Entró Bs 80.00");
    await page.getByRole("radio", { name: "14 días" }).click();
    await expect(page.getByRole("radio", { name: "14 días" })).toHaveAttribute("aria-checked", "true");
    await sinDesborde(page);

    // año: sin elegir cantidad; las filas solo se miran
    await agrupar.getByRole("radio", { name: "Año" }).click();
    await expect(page.getByRole("heading", { name: "Saldo al cierre de cada año" })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Cuánto mostrar" })).toHaveCount(0);
    await expect(filas.first()).toContainText(String(new Date().getFullYear()));
    await expect(filas.first().getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("saldo-ultimo")).toHaveText("Bs 30.00");
  });
});
