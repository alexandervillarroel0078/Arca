// Lógica de la carga de varios movimientos: filas nuevas, errores, totales, envío y errores del servidor.
import { describe, expect, it } from "vitest";
import { aMonto } from "./montos";
import {
  aEnvio, diaAnterior, duplicarFila, efectoDeFila, erroresDeFila, erroresDelServidor, etiquetaFecha, filaNueva, hayAlgoEscrito, totales, type Fila,
} from "./varios";

const HOY = "2026-12-03";
const AHORA = { fecha: HOY, hora: "10:00" };
const fila = (c: Partial<Fila> = {}): Fila => ({ ...filaNueva(HOY), monto: "10", ...c });

describe("filaNueva", () => {
  it("la primera es un depósito de hoy; las siguientes copian tipo, fecha y destino de la anterior (no el monto)", () => {
    const a = filaNueva(HOY);
    expect(a).toMatchObject({ tipo: "deposito", fecha: HOY, monto: "", destinoId: null, personaTipo: "sin_identificar" });
    const b = filaNueva(HOY, { ...a, tipo: "traspaso", fecha: "2026-11-30", destinoId: 7, monto: "5", nota: "x" });
    expect(b).toMatchObject({ tipo: "traspaso", fecha: "2026-11-30", destinoId: 7, monto: "", nota: "" });
    expect(b.clave).not.toBe(a.clave);
  });
});

describe("erroresDeFila", () => {
  it("una fila correcta no tiene errores", () => {
    expect(erroresDeFila(fila(), "BS", false, [], AHORA)).toEqual({});
  });
  it("monto, destino, fecha futura, hora futura y persona", () => {
    expect(erroresDeFila(fila({ monto: "" }), "BS", false, [], AHORA).monto).toBe("Escribe el monto");
    expect(erroresDeFila(fila({ monto: "1.234" }), "BS", false, [], AHORA).monto).toMatch(/2 decimales/);
    expect(erroresDeFila(fila({ tipo: "traspaso" }), "BS", false, [5], AHORA).destino).toBeTruthy();
    expect(erroresDeFila(fila({ tipo: "traspaso", destinoId: 9 }), "BS", false, [5], AHORA).destino).toBeTruthy(); // ya no es válido
    expect(erroresDeFila(fila({ tipo: "traspaso", destinoId: 5 }), "BS", false, [5], AHORA).destino).toBeUndefined();
    expect(erroresDeFila(fila({ fecha: "2026-12-04" }), "BS", false, [], AHORA).fecha).toMatch(/posterior a hoy/);
    expect(erroresDeFila(fila({ hora: "11:00" }), "BS", false, [], AHORA).hora).toMatch(/posterior/);
    expect(erroresDeFila(fila({ personaTipo: "miembro" }), "BS", false, [], AHORA).persona).toBe("Elige a la persona");
    expect(erroresDeFila(fila({ personaTipo: "otra", otra: "  " }), "BS", false, [], AHORA).persona).toBe("Escribe el nombre");
  });
  it("la comisión solo se valida en retiros de cuentas cripto", () => {
    expect(erroresDeFila(fila({ tipo: "retiro", comision: "abc" }), "BTC", true, [], AHORA).comision).toBeTruthy();
    expect(erroresDeFila(fila({ tipo: "retiro", comision: "abc" }), "BS", false, [], AHORA).comision).toBeUndefined();
  });
});

describe("totales", () => {
  it("suma entradas y salidas (traspaso y comisión salen) y calcula el saldo después", () => {
    const filas = [
      fila({ monto: "100" }),
      fila({ tipo: "retiro", monto: "30,50" }),
      fila({ tipo: "traspaso", monto: "20", destinoId: 2 }),
      fila({ monto: "" }), // aún sin monto: no cuenta
    ];
    const t = totales(filas, false, aMonto("10"));
    expect(t.entra).toBe(aMonto("100"));
    expect(t.sale).toBe(aMonto("50.50"));
    expect(t.saldoFinal).toBe(aMonto("59.50"));
    expect(efectoDeFila(fila({ tipo: "retiro", monto: "1", comision: "0.5" }), true)).toBe(-aMonto("1.5")!);
    expect(totales(filas, false, null).saldoFinal).toBeNull();
  });
});

describe("aEnvio", () => {
  it("manda solo lo que corresponde al tipo, con coma decimal convertida", () => {
    expect(aEnvio(fila({ monto: "12,5", nota: " luz ", hora: "08:30:00" }), false)).toEqual({
      tipo: "deposito", monto: "12.5", fecha: HOY, hora: "08:30", nota: "luz", persona_tipo: "sin_identificar",
    });
    expect(aEnvio(fila({ tipo: "traspaso", destinoId: 4, comision: "1" }), true)).toEqual({
      tipo: "traspaso", monto: "10", cuenta_destino_id: 4, fecha: HOY, persona_tipo: "sin_identificar",
    });
    expect(aEnvio(fila({ tipo: "retiro", comision: "0,1", personaTipo: "otra", otra: " Juan " }), true)).toMatchObject({
      comision: "0.1", persona_tipo: "otra", persona_nombre: "Juan",
    });
    expect(aEnvio(fila({ personaTipo: "miembro", miembroId: 3 }), false)).toMatchObject({ persona_tipo: "miembro", persona_usuario_id: 3 });
  });
});

describe("erroresDelServidor", () => {
  it("convierte detail.filas en errores por fila (juntando los de una misma fila)", () => {
    expect(erroresDelServidor({ mensaje: "x", filas: [{ fila: 0, detalle: "a" }, { fila: 2, detalle: "b" }, { fila: 2, detalle: "c" }] }))
      .toEqual({ 0: "a", 2: "b. c" });
    expect(erroresDelServidor("texto")).toBeNull();
    expect(erroresDelServidor([{ loc: ["body"], msg: "x" }])).toBeNull();
  });
});

describe("ayudas de la carga compacta", () => {
  it("diaAnterior cruza meses y años (incluido el 29 de febrero)", () => {
    expect(diaAnterior("2026-12-04")).toBe("2026-12-03");
    expect(diaAnterior("2026-12-01")).toBe("2026-11-30");
    expect(diaAnterior("2027-01-01")).toBe("2026-12-31");
    expect(diaAnterior("2028-03-01")).toBe("2028-02-29");
  });
  it("etiquetaFecha: Hoy, Ayer o el día corto", () => {
    expect(etiquetaFecha("2026-12-04", "2026-12-04")).toBe("Hoy");
    expect(etiquetaFecha("2026-12-03", "2026-12-04")).toBe("Ayer");
    expect(etiquetaFecha("2026-12-01", "2026-12-04")).toBe("1 dic");
  });
  it("duplicarFila copia todo menos la clave", () => {
    const f = { ...filaNueva("2026-12-04"), monto: "5", nota: "x", tipo: "retiro" as const };
    const d = duplicarFila(f);
    expect(d.clave).not.toBe(f.clave);
    expect({ ...d, clave: 0 }).toEqual({ ...f, clave: 0 });
  });
  it("hayAlgoEscrito: una fila vacía no; un monto, una nota o una segunda fila sí", () => {
    const vacia = filaNueva("2026-12-04");
    expect(hayAlgoEscrito([vacia])).toBe(false);
    expect(hayAlgoEscrito([{ ...vacia, monto: " " }])).toBe(false);
    expect(hayAlgoEscrito([{ ...vacia, monto: "1" }])).toBe(true);
    expect(hayAlgoEscrito([{ ...vacia, nota: "n" }])).toBe(true);
    expect(hayAlgoEscrito([vacia, filaNueva("2026-12-04")])).toBe(true);
  });
});
