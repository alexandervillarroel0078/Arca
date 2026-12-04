from datetime import date
from typing import Literal

from fastapi import APIRouter, Query, Response

from app.core.anulable import AnulacionIn, ReactivacionIn
from app.core.deps import Ctx, DbSession
from app.modulos.cuentas import service
from app.modulos.cuentas.schemas import (
    AjusteCrear, Catalogo, ConfirmarIn, CuentaCrear, CuentaEditar, CuentaFuenteOut, CuentaOut, CuentasOut,
    DepositoCrear, MovimientoCuentaOut, MovimientoFechaEditar, PorConfirmarResumen, RechazarIn, RetiroCrear,
    TraspasoCrear, VariosCrear, VariosOut, Agrupacion, ResumenCuenta,
)
from app.modulos.visibilidad.cambios import VisibilidadCambiar

# Nota: no hay DELETE. Cuentas y movimientos se anulan y se pueden reactivar; de un movimiento solo se corrige la fecha.
# Las rutas fijas van ANTES de /{cuenta_id}.
router = APIRouter(prefix="/cuentas", tags=["cuentas"])


@router.get("", response_model=CuentasOut)
def listar(db: DbSession, ctx: Ctx, ver_anuladas: bool = False):
    """Solo las cuentas que ves, con totales por moneda (sin conversion; sin cuentas anuladas)."""
    return service.listar(db, ctx, ver_anuladas)


@router.post("", response_model=CuentaOut, status_code=201)
def crear(datos: CuentaCrear, db: DbSession, ctx: Ctx, response: Response):
    salida, creado = service.crear(db, ctx, datos)
    if not creado:
        response.status_code = 200
    return salida


@router.get("/catalogo", response_model=Catalogo)
def catalogo(ctx: Ctx):
    """Monedas con sus decimales, tipos, bancos, plataformas y el aviso de las notas (para armar el formulario)."""
    return service.catalogo()


@router.get("/movimientos", response_model=list[MovimientoCuentaOut])
def listar_movimientos(
    db: DbSession,
    ctx: Ctx,
    tipo: Literal["deposito", "retiro", "traspaso", "ajuste"] | None = None,
    ver_anulados: bool = False,
    desde: date | None = None,
    hasta: date | None = None,
    limite: int = Query(default=100, ge=1, le=500),
    desplazamiento: int = Query(default=0, ge=0),
):
    return service.listar_movimientos(db, ctx, None, tipo, ver_anulados, limite, desplazamiento, desde, hasta)


@router.post("/traspasos", response_model=MovimientoCuentaOut, status_code=201)
def traspaso(datos: TraspasoCrear, db: DbSession, ctx: Ctx, response: Response):
    """Mueve el MISMO monto entre dos cuentas de la misma moneda. Exige ser dueño o encargado de AMBAS."""
    salida, creado = service.registrar_traspaso(db, ctx, datos)
    if not creado:
        response.status_code = 200
    return salida


@router.get("/fuentes", response_model=list[CuentaFuenteOut])
def fuentes(db: DbSession, ctx: Ctx):
    """Cuentas que se pueden elegir como "Banco" al registrar un gasto, ingreso o apoyo (activas, en Bs, que ves)."""
    return service.cuentas_fuente(db, ctx)


@router.get("/por-confirmar", response_model=list[MovimientoCuentaOut])
def por_confirmar(db: DbSession, ctx: Ctx):
    """Bandeja "Por confirmar": pagos con banco pendientes en tus cuentas (eres dueño o encargado)."""
    return service.por_confirmar(db, ctx)


@router.get("/por-confirmar/resumen", response_model=PorConfirmarResumen)
def por_confirmar_resumen(db: DbSession, ctx: Ctx):
    """Contador del menú y avisos de pagos rechazados de tus registros."""
    return service.resumen_por_confirmar(db, ctx)


@router.post("/movimientos/{movimiento_id}/confirmar", response_model=MovimientoCuentaOut)
def confirmar(movimiento_id: int, db: DbSession, ctx: Ctx, datos: ConfirmarIn | None = None):
    """Solo el dueño o el encargado. Desde ahora suma al saldo, con la fecha y hora de la confirmación."""
    return service.confirmar(db, ctx, movimiento_id, datos.version_base if datos else None)


@router.post("/movimientos/{movimiento_id}/rechazar", response_model=MovimientoCuentaOut)
def rechazar(movimiento_id: int, db: DbSession, ctx: Ctx, datos: RechazarIn | None = None):
    """Solo el dueño o el encargado. El registro de origen vuelve a Efectivo (no se anula)."""
    return service.rechazar(db, ctx, movimiento_id, datos.motivo if datos else None, datos.version_base if datos else None)


@router.get("/movimientos/{movimiento_id}", response_model=MovimientoCuentaOut)
def obtener_movimiento(movimiento_id: int, db: DbSession, ctx: Ctx):
    return service.obtener_movimiento(db, ctx, movimiento_id)


@router.patch("/movimientos/{movimiento_id}", response_model=MovimientoCuentaOut)
def cambiar_fecha_movimiento(movimiento_id: int, datos: MovimientoFechaEditar, db: DbSession, ctx: Ctx):
    """Corrige SOLO la fecha (dueño o encargado de todas sus cuentas). Nunca en un ajuste por conteo ni a futuro."""
    return service.cambiar_fecha_movimiento(db, ctx, movimiento_id, datos)


@router.post("/movimientos/{movimiento_id}/anular", response_model=MovimientoCuentaOut)
def anular_movimiento(movimiento_id: int, datos: AnulacionIn, db: DbSession, ctx: Ctx):
    return service.anular_movimiento(db, ctx, movimiento_id, datos.motivo, datos.version_base)


@router.post("/movimientos/{movimiento_id}/reactivar", response_model=MovimientoCuentaOut)
def reactivar_movimiento(movimiento_id: int, db: DbSession, ctx: Ctx, datos: ReactivacionIn | None = None):
    return service.reactivar_movimiento(db, ctx, movimiento_id, datos.version_base if datos else None)


@router.get("/{cuenta_id}", response_model=CuentaOut)
def obtener(cuenta_id: int, db: DbSession, ctx: Ctx):
    return service.obtener(db, ctx, cuenta_id)


@router.patch("/{cuenta_id}", response_model=CuentaOut)
def editar(cuenta_id: int, datos: CuentaEditar, db: DbSession, ctx: Ctx):
    return service.editar(db, ctx, cuenta_id, datos)


@router.post("/{cuenta_id}/anular", response_model=CuentaOut)
def anular(cuenta_id: int, datos: AnulacionIn, db: DbSession, ctx: Ctx):
    return service.anular(db, ctx, cuenta_id, datos.motivo, datos.version_base)


@router.post("/{cuenta_id}/reactivar", response_model=CuentaOut)
def reactivar(cuenta_id: int, db: DbSession, ctx: Ctx, datos: ReactivacionIn | None = None):
    return service.reactivar(db, ctx, cuenta_id, datos.version_base if datos else None)


@router.patch("/{cuenta_id}/visibilidad", response_model=CuentaOut)
def visibilidad(cuenta_id: int, datos: VisibilidadCambiar, db: DbSession, ctx: Ctx):
    """Cambia quién la ve (solo el dueño). Los movimientos heredan la visibilidad de su cuenta."""
    return service.cambiar_visibilidad(db, ctx, cuenta_id, datos)


@router.get("/{cuenta_id}/movimientos", response_model=list[MovimientoCuentaOut])
def movimientos_de(
    cuenta_id: int,
    db: DbSession,
    ctx: Ctx,
    tipo: Literal["deposito", "retiro", "traspaso", "ajuste"] | None = None,
    ver_anulados: bool = False,
    desde: date | None = None,
    hasta: date | None = None,
    limite: int = Query(default=100, ge=1, le=500),
    desplazamiento: int = Query(default=0, ge=0),
):
    return service.listar_movimientos(db, ctx, cuenta_id, tipo, ver_anulados, limite, desplazamiento, desde, hasta)


@router.get("/{cuenta_id}/resumen", response_model=ResumenCuenta)
def resumen(
    cuenta_id: int, db: DbSession, ctx: Ctx, agrupar: Agrupacion = "mes", cantidad: int = Query(default=6, ge=1, le=31),
):
    """Graficas de la cuenta: por dia, semana (lunes a domingo), mes o año CALENDARIO, lo que entro y salio,
    traspasos y ajustes aparte, y el saldo al cierre. Tope de tramos segun la agrupacion (ver service.MAX_TRAMOS)."""
    return service.resumen(db, ctx, cuenta_id, agrupar, cantidad)


@router.post("/{cuenta_id}/depositos", response_model=MovimientoCuentaOut, status_code=201)
def deposito(cuenta_id: int, datos: DepositoCrear, db: DbSession, ctx: Ctx, response: Response):
    salida, creado = service.registrar_deposito(db, ctx, cuenta_id, datos)
    if not creado:
        response.status_code = 200
    return salida


@router.post("/{cuenta_id}/retiros", response_model=MovimientoCuentaOut, status_code=201)
def retiro(cuenta_id: int, datos: RetiroCrear, db: DbSession, ctx: Ctx, response: Response):
    """Retiro. En cuentas cripto admite `comision` de red, que se descuenta además del monto."""
    salida, creado = service.registrar_retiro(db, ctx, cuenta_id, datos)
    if not creado:
        response.status_code = 200
    return salida


@router.post("/{cuenta_id}/varios", response_model=VariosOut, status_code=201)
def varios(cuenta_id: int, datos: VariosCrear, db: DbSession, ctx: Ctx, response: Response):
    """Varios depósitos, retiros y traspasos de la cuenta en una sola carga: se guardan TODOS o ninguno."""
    salida, creado = service.registrar_varios(db, ctx, cuenta_id, datos)
    if not creado:
        response.status_code = 200
    return salida


@router.post("/{cuenta_id}/ajustes", response_model=MovimientoCuentaOut, status_code=201)
def ajuste(cuenta_id: int, datos: AjusteCrear, db: DbSession, ctx: Ctx, response: Response):
    """Ajuste por conteo: indicas el saldo real y el sistema registra la diferencia."""
    salida, creado = service.registrar_ajuste(db, ctx, cuenta_id, datos)
    if not creado:
        response.status_code = 200
    return salida
