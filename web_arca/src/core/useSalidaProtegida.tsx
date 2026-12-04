import { useEffect, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useConfirmar } from "./DialogoConfirmar";

/**
 * Pregunta antes de salir de una pantalla con algo escrito sin guardar. Cubre:
 * - los enlaces de la app (la barra de abajo, cualquier <a> interno): se pide confirmar y luego se navega;
 * - "Volver" del encabezado: pasarle `antesDeVolver` a <Encabezado>;
 * - recargar o cerrar la pestaña: el aviso propio del navegador.
 * No cubre el botón "atrás" del navegador o del teléfono: la app usa BrowserRouter, que no permite bloquearlo.
 */
export function useSalidaProtegida(activa: boolean, mensaje: string): {
  antesDeVolver: (seguir: () => void) => void;
  dialogo: ReactNode;
} {
  const navegar = useNavigate();
  const { confirmar, dialogo } = useConfirmar();
  const estado = useRef({ activa, mensaje, confirmar, navegar });
  estado.current = { activa, mensaje, confirmar, navegar };

  useEffect(() => {
    const preguntar = (seguir: () => void) =>
      estado.current.confirmar({ titulo: "¿Salir sin guardar?", mensaje: estado.current.mensaje, ejecutar: seguir });

    const alDescargar = (e: BeforeUnloadEvent) => {
      if (!estado.current.activa) return;
      e.preventDefault();
      e.returnValue = ""; // algunos navegadores lo necesitan para mostrar su aviso
    };
    // en captura: llega antes que el manejador de <Link> de React Router
    const alClic = (e: MouseEvent) => {
      if (!estado.current.activa || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== window.location.origin) return;
      const destino = `${a.pathname}${a.search}${a.hash}`;
      if (destino === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
      e.preventDefault();
      e.stopPropagation();
      preguntar(() => estado.current.navegar(destino));
    };
    window.addEventListener("beforeunload", alDescargar);
    document.addEventListener("click", alClic, true);
    return () => {
      window.removeEventListener("beforeunload", alDescargar);
      document.removeEventListener("click", alClic, true);
    };
  }, []);

  const antesDeVolver = (seguir: () => void) => {
    if (!estado.current.activa) return seguir();
    estado.current.confirmar({ titulo: "¿Salir sin guardar?", mensaje: estado.current.mensaje, ejecutar: seguir });
  };
  return { antesDeVolver, dialogo };
}
