// Gráficas de una cuenta: agrupaciones, etiquetas de cada tramo, escala con el cero, puntos negativos, largo de barras.
import { describe, expect, it } from "vitest";
import { AGRUPACIONES, aproximado, etiquetaTramo, largo, maximoBarras, mesDeTramo, opcionDe, puntosSaldo, tieneAparte, tramoTocable } from "./graficas";

const mes = (saldo_cierre: string, saldo_negativo = saldo_cierre.startsWith("-")) => ({ saldo_cierre, saldo_negativo });

describe("puntosSaldo", () => {
  it("reparte los meses a lo ancho y el mayor saldo queda arriba", () => {
    const { puntos, yCero } = puntosSaldo([mes("0.00"), mes("50.00"), mes("100.00")], 100, 100, 0);
    expect(puntos.map((p) => p.x)).toEqual([0, 50, 100]);
    expect(puntos.map((p) => p.y)).toEqual([100, 50, 0]);
    expect(yCero).toBe(100);
  });
  it("la escala incluye el cero: un saldo negativo queda debajo de su línea y se marca", () => {
    const { puntos, yCero } = puntosSaldo([mes("100.00"), mes("-100.00")], 100, 100, 0);
    expect(yCero).toBe(50);
    expect(puntos[1].y).toBeGreaterThan(yCero);
    expect(puntos.map((p) => p.negativo)).toEqual([false, true]);
  });
  it("un solo mes va al centro; todo en cero no divide por cero", () => {
    const { puntos } = puntosSaldo([mes("0.00")], 100, 100, 10);
    expect(puntos[0].x).toBe(50);
    expect(Number.isFinite(puntos[0].y)).toBe(true);
  });
});

describe("barras", () => {
  it("el máximo es lo mayor que entró o salió; nunca 0", () => {
    expect(maximoBarras([{ entro: "10.00", salio: "40.00" }, { entro: "20.00", salio: "0.00" }])).toBe(40);
    expect(maximoBarras([{ entro: "0.00", salio: "0.00" }])).toBe(1);
  });
  it("largo: 0 no dibuja, un monto chico se ve al menos 2 %, nunca más de 100 %", () => {
    expect(largo("0.00", 40)).toBe(0);
    expect(largo("0.01", 40)).toBe(2);
    expect(largo("20.00", 40)).toBe(50);
    expect(largo("80.00", 40)).toBe(100);
  });
  it("aproximado sirve para BTC y negativos", () => {
    expect(aproximado("0.00012345")).toBeCloseTo(0.00012345, 10);
    expect(aproximado("-15.50")).toBe(-15.5);
  });
  it("tieneAparte solo si hubo traspasos o ajustes", () => {
    expect(tieneAparte({ traspasos_entrada: "0.00", traspasos_salida: "0.00", ajustes: "0.00" })).toBe(false);
    expect(tieneAparte({ traspasos_entrada: "0.00", traspasos_salida: "0.00", ajustes: "-1.00" })).toBe(true);
  });
});

describe("agrupaciones", () => {
  it("día, semana, mes y año, en ese orden; mes con 6 por defecto como antes", () => {
    expect(AGRUPACIONES.map((a) => a.valor)).toEqual(["dia", "semana", "mes", "anio"]);
    expect(opcionDe("mes")).toMatchObject({ cantidades: [3, 6, 12], porDefecto: 6 });
    expect(opcionDe("dia").cantidades).toEqual([7, 14]);
    expect(opcionDe("semana").cantidades).toEqual([4, 8, 12]);
    expect(opcionDe("anio").cantidades).toEqual([]); // el año muestra toda la vida de la cuenta
  });
  it("cada cantidad entra en el tope del servidor (día 31, semana 26, mes 24, año 20)", () => {
    const tope = { dia: 31, semana: 26, mes: 24, anio: 20 };
    for (const a of AGRUPACIONES) for (const n of [...a.cantidades, a.porDefecto]) expect(n).toBeLessThanOrEqual(tope[a.valor]);
  });
  it("solo el año no lleva al detalle", () => {
    expect(AGRUPACIONES.filter((a) => !tramoTocable(a.valor)).map((a) => a.valor)).toEqual(["anio"]);
  });
});

describe("etiquetaTramo y mesDeTramo", () => {
  it("día con su día de la semana; corto sin él", () => {
    const t = { inicio: "2026-11-30", fin: "2026-11-30" };
    expect(etiquetaTramo(t, "dia")).toBe("30 nov (lun)");
    expect(etiquetaTramo(t, "dia", true)).toBe("30 nov");
  });
  it("semana del mismo mes, que cruza el mes y que cruza el año", () => {
    expect(etiquetaTramo({ inicio: "2026-12-07", fin: "2026-12-13" }, "semana")).toBe("7 – 13 dic");
    expect(etiquetaTramo({ inicio: "2026-11-30", fin: "2026-12-06" }, "semana")).toBe("30 nov – 6 dic");
    expect(etiquetaTramo({ inicio: "2026-12-28", fin: "2027-01-03" }, "semana")).toBe("28 dic – 3 ene");
    expect(etiquetaTramo({ inicio: "2026-11-30", fin: "2026-12-06" }, "semana", true)).toBe("30 nov");
  });
  it("mes y año", () => {
    const t = { inicio: "2026-12-01", fin: "2026-12-31" };
    expect(etiquetaTramo(t, "mes")).toBe("Diciembre 2026");
    expect(etiquetaTramo(t, "mes", true)).toBe("dic 26");
    expect(etiquetaTramo({ inicio: "2026-01-01", fin: "2026-12-31" }, "anio")).toBe("2026");
  });
  it("una semana que cruza meses lleva al mes de su primer día", () => {
    expect(mesDeTramo({ inicio: "2026-11-30" })).toBe("2026-11");
    expect(mesDeTramo({ inicio: "2026-12-07" })).toBe("2026-12");
  });
});
