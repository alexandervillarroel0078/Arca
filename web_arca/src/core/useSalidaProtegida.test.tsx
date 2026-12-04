// Salir de una pantalla con algo sin guardar: los enlaces de la app y "Volver" preguntan antes; sin cambios, no.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AvisoProvider } from "./Aviso";
import Encabezado from "./Encabezado";
import { useSalidaProtegida } from "./useSalidaProtegida";

function Formulario() {
  const [texto, setTexto] = useState("");
  const salida = useSalidaProtegida(texto !== "", "Se perderá lo que escribiste.");
  return (
    <div>
      <Encabezado titulo="Formulario" volverA="/inicio" antesDeVolver={salida.antesDeVolver} />
      <input aria-label="Texto" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <Link to="/otra">Ir a otra</Link>
      {salida.dialogo}
    </div>
  );
}
function Ruta() {
  return <div data-testid="ruta">{useLocation().pathname}</div>;
}
const montar = () =>
  render(
    <AvisoProvider>
      <MemoryRouter initialEntries={["/form"]}>
        <Routes>
          <Route path="/form" element={<Formulario />} />
          <Route path="*" element={<div>otra pantalla</div>} />
        </Routes>
        <Ruta />
      </MemoryRouter>
    </AvisoProvider>,
  );

describe("useSalidaProtegida", () => {
  it("sin nada escrito, un enlace navega directo", async () => {
    montar();
    await userEvent.click(screen.getByRole("link", { name: "Ir a otra" }));
    expect(screen.getByTestId("ruta")).toHaveTextContent("/otra");
  });

  it("con algo escrito, un enlace pregunta: Cancelar se queda, Confirmar navega", async () => {
    const u = userEvent.setup();
    montar();
    await u.type(screen.getByLabelText("Texto"), "hola");
    await u.click(screen.getByRole("link", { name: "Ir a otra" }));
    const d = screen.getByRole("dialog", { name: "¿Salir sin guardar?" });
    expect(d).toHaveTextContent("Se perderá lo que escribiste.");
    expect(screen.getByTestId("ruta")).toHaveTextContent("/form");
    await u.click(within(d).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByLabelText("Texto")).toHaveValue("hola");

    await u.click(screen.getByRole("link", { name: "Ir a otra" }));
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("otra pantalla")).toBeInTheDocument();
    expect(screen.getByTestId("ruta")).toHaveTextContent("/otra");
  });

  it("con algo escrito, «Volver» pregunta", async () => {
    const u = userEvent.setup();
    montar();
    await u.type(screen.getByLabelText("Texto"), "x");
    await u.click(screen.getByRole("button", { name: "Volver" }));
    await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirmar" }));
    expect(screen.getByTestId("ruta")).toHaveTextContent("/inicio");
  });

  it("recargar o cerrar con algo escrito pide el aviso del navegador", async () => {
    const u = userEvent.setup();
    montar();
    const antes = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(antes);
    expect(antes.defaultPrevented).toBe(false);
    await u.type(screen.getByLabelText("Texto"), "x");
    const despues = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(despues);
    expect(despues.defaultPrevented).toBe(true);
  });
});
