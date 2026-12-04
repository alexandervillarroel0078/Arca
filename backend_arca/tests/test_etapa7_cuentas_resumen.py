"""Cuentas - RESUMEN por tramos para las graficas (GET /api/cuentas/{id}/resumen?agrupar=&cantidad=).

Tramos CALENDARIO: dia, semana (lunes a domingo), mes (como el detalle de la cuenta) o año; los ultimos `cantidad`
hasta el actual. Mismas reglas que el saldo:
solo activos y confirmados; un traspaso resta en el origen y suma en el destino. Nunca antes del primer tramo de la
cuenta. El saldo al cierre del ultimo tramo es el saldo actual.
"""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import update

from app.modulos.cuentas.models import Cuenta, CuentaMovimiento
from app.modulos.cuentas.service import inicio_tramo, tramo_anterior, tramo_siguiente
from app.modulos.periodos.calculo import hoy_la_paz
from tests.conftest import SesionTest
from tests.util_cuentas import cuenta, mov, mundo, saldo, traspaso

HOY = hoy_la_paz()


def _mes(n_atras: int) -> date:
    """Primer dia del mes `n_atras` meses antes del actual."""
    d = HOY.replace(day=1)
    for _ in range(n_atras):
        d = (d - timedelta(days=1)).replace(day=1)
    return d


def _clave(d: date) -> str:
    return f"{d.year}-{d.month:02d}"


def _dia(n_atras: int, dia: int = 10) -> str:
    """Un dia del mes `n_atras` (nunca en el futuro)."""
    d = _mes(n_atras).replace(day=dia)
    return min(d, HOY).isoformat()


def _crear_hace(cuenta_id: int, n_meses: int) -> None:
    """Simula que la cuenta se creo hace `n_meses` meses."""
    with SesionTest() as db:
        db.execute(update(Cuenta).where(Cuenta.id == cuenta_id).values(
            creado_en=datetime.combine(_mes(n_meses), datetime.min.time(), timezone.utc) + timedelta(days=1)))
        db.commit()


def _resumen(client, h, cuenta_id, expect=200, **params):
    r = client.get(f"/api/cuentas/{cuenta_id}/resumen", headers=h, params=params)
    assert r.status_code == expect, r.text
    return r.json()


def test_suma_por_tipo_y_saldo_al_cierre_de_cada_mes(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="100")["id"]
    b = cuenta(client, d, nombre="Otra")["id"]
    _crear_hace(a, 3)
    mov(client, d, a, "depositos", monto="50", fecha=_dia(2))
    mov(client, d, a, "retiros", monto="20", fecha=_dia(2, 12))
    traspaso(client, d, a, b, "10", fecha=_dia(1))
    traspaso(client, d, b, a, "4", fecha=_dia(1, 15))
    mov(client, d, a, "depositos", monto="1", fecha=HOY.isoformat())

    r = _resumen(client, d, a, agrupar="mes", cantidad=4)
    assert r["moneda"] == "BS" and r["cuenta_id"] == a
    meses = {x["inicio"][:7]: x for x in r["tramos"]}
    assert list(meses) == [_clave(_mes(i)) for i in (3, 2, 1, 0)]
    hace3, hace2, hace1, actual = (meses[_clave(_mes(i))] for i in (3, 2, 1, 0))
    assert (hace3["entro"], hace3["salio"], hace3["variacion"], hace3["saldo_cierre"]) == ("0.00", "0.00", "0.00", "100.00")
    assert (hace2["entro"], hace2["salio"], hace2["variacion"], hace2["saldo_cierre"]) == ("50.00", "20.00", "30.00", "130.00")
    assert (hace1["traspasos_salida"], hace1["traspasos_entrada"], hace1["variacion"], hace1["saldo_cierre"]) == (
        "10.00", "4.00", "-6.00", "124.00")
    assert actual["saldo_cierre"] == r["saldo"] == saldo(client, d, a) == "125.00"
    # en la cuenta destino el traspaso suma
    rb = {x["inicio"][:7]: x for x in _resumen(client, d, b, agrupar="mes", cantidad=2)["tramos"]}
    assert rb[_clave(_mes(1))]["traspasos_entrada"] == "10.00" and rb[_clave(_mes(1))]["traspasos_salida"] == "4.00"


def test_no_cuentan_anulados_pendientes_ni_rechazados(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    dep = mov(client, d, a, "depositos", monto="5")
    client.post(f"/api/cuentas/movimientos/{dep['id']}/anular", headers=d, json={})
    pend = mov(client, d, a, "depositos", monto="7")
    rech = mov(client, d, a, "depositos", monto="9")
    with SesionTest() as db:  # simula pagos vinculados por confirmar / rechazados (no pasan por la pantalla de cuentas)
        db.execute(update(CuentaMovimiento).where(CuentaMovimiento.id == pend["id"]).values(
            estado="pendiente", origen_tipo="movimiento", origen_id=999001))
        db.execute(update(CuentaMovimiento).where(CuentaMovimiento.id == rech["id"]).values(
            estado="rechazado", origen_tipo="movimiento", origen_id=999002))
        db.commit()
    r = _resumen(client, d, a, agrupar="mes", cantidad=1)
    assert r["tramos"][-1]["entro"] == "0.00"
    assert r["saldo"] == saldo(client, d, a) == "10.00"


def test_ajustes_netos_y_comision_de_red_en_lo_que_salio(client):
    m = mundo(client)
    d = m.h["dueno"]
    btc = cuenta(client, d, nombre="Fria", tipo="cripto", banco="Binance", moneda="BTC", saldo_inicial="1")["id"]
    mov(client, d, btc, "retiros", monto="0.1", comision="0.0001")
    mov(client, d, btc, "ajustes", saldo_declarado="0.95")  # saldo era 0.8999 -> +0.0501
    x = _resumen(client, d, btc, agrupar="mes", cantidad=1)["tramos"][-1]
    assert x["salio"] == "0.10010000"
    assert x["ajustes"] == "0.05010000"
    assert x["saldo_cierre"] == "0.95000000"


def test_saldo_anterior_a_la_ventana_y_meses_sin_movimientos(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    _crear_hace(a, 10)
    mov(client, d, a, "depositos", monto="5", fecha=_dia(8))  # antes de la ventana de 3 meses
    r = _resumen(client, d, a, agrupar="mes", cantidad=3)
    assert [x["inicio"][:7] for x in r["tramos"]] == [_clave(_mes(i)) for i in (2, 1, 0)]
    assert all(x["variacion"] == "0.00" and x["saldo_cierre"] == "15.00" for x in r["tramos"])


def test_no_empieza_antes_de_la_cuenta_salvo_movimientos_con_fecha_anterior(client):
    m = mundo(client)
    d = m.h["dueno"]
    nueva = cuenta(client, d)["id"]
    assert [x["inicio"][:7] for x in _resumen(client, d, nueva, agrupar="mes", cantidad=12)["tramos"]] == [_clave(_mes(0))]
    # un movimiento registrado con fecha de hace 2 meses extiende el inicio
    mov(client, d, nueva, "depositos", monto="3", fecha=_dia(2))
    assert len(_resumen(client, d, nueva, agrupar="mes", cantidad=12)["tramos"]) == 3


def test_saldo_negativo_por_mes(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="5")["id"]
    _crear_hace(a, 1)
    mov(client, d, a, "retiros", monto="8", fecha=_dia(1))
    mov(client, d, a, "depositos", monto="10")
    hace1, actual = _resumen(client, d, a, agrupar="mes", cantidad=2)["tramos"]
    assert (hace1["saldo_cierre"], hace1["saldo_negativo"]) == ("-3.00", True)
    assert (actual["saldo_cierre"], actual["saldo_negativo"]) == ("7.00", False)


def test_permisos_quien_ve_la_cuenta_ve_el_resumen(client):
    m = mundo(client)
    privada = cuenta(client, m.h["dueno"], visibilidad="solo_yo")["id"]
    familia = cuenta(client, m.h["dueno"], nombre="Comun", visibilidad="familia")["id"]
    for quien in ("admin", "otro", "ajeno"):
        _resumen(client, m.h[quien], privada, expect=404)
    _resumen(client, m.h["ajeno"], familia, expect=404)
    _resumen(client, m.h["otro"], familia)  # la ve: ve sus graficas aunque no pueda registrar
    _resumen(client, m.h["dueno"], 999999, expect=404)


# ------------------------------------------------------------------ dia, semana y año
def _crear_dias_atras(cuenta_id: int, dias: int) -> None:
    with SesionTest() as db:
        db.execute(update(Cuenta).where(Cuenta.id == cuenta_id).values(
            creado_en=datetime.combine(HOY - timedelta(days=dias), datetime.min.time(), timezone.utc) + timedelta(hours=12)))
        db.commit()


def test_tramos_de_calendario_puros():
    # semana de lunes a domingo, aunque cruce el mes o el año
    assert inicio_tramo(date(2026, 12, 3), "semana") == date(2026, 11, 30)  # jueves -> lunes del mes anterior
    assert inicio_tramo(date(2026, 11, 30), "semana") == date(2026, 11, 30)  # un lunes es su propio inicio
    assert inicio_tramo(date(2027, 1, 3), "semana") == date(2026, 12, 28)  # domingo -> lunes del año anterior
    assert inicio_tramo(date(2026, 12, 31), "mes") == date(2026, 12, 1)
    assert inicio_tramo(date(2026, 12, 31), "anio") == date(2026, 1, 1)
    assert inicio_tramo(date(2026, 12, 31), "dia") == date(2026, 12, 31)
    # siguiente y anterior, en los bordes de mes y año
    assert tramo_siguiente(date(2026, 12, 31), "dia") == date(2027, 1, 1)
    assert tramo_anterior(date(2027, 1, 1), "dia") == date(2026, 12, 31)
    assert tramo_siguiente(date(2026, 12, 28), "semana") == date(2027, 1, 4)
    assert tramo_anterior(date(2027, 1, 4), "semana") == date(2026, 12, 28)
    assert tramo_siguiente(date(2026, 12, 1), "mes") == date(2027, 1, 1)
    assert tramo_anterior(date(2027, 1, 1), "mes") == date(2026, 12, 1)
    assert tramo_siguiente(date(2026, 1, 1), "anio") == date(2027, 1, 1)
    assert tramo_anterior(date(2026, 1, 1), "anio") == date(2025, 1, 1)


def test_por_dia(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    _crear_dias_atras(a, 20)
    mov(client, d, a, "depositos", monto="5", fecha=(HOY - timedelta(days=2)).isoformat())
    mov(client, d, a, "retiros", monto="3", fecha=HOY.isoformat())
    mov(client, d, a, "depositos", monto="100", fecha=(HOY - timedelta(days=10)).isoformat())  # antes de los 7 dias
    r = _resumen(client, d, a, agrupar="dia", cantidad=7)
    assert r["agrupar"] == "dia"
    tramos = r["tramos"]
    assert [t["inicio"] for t in tramos] == [(HOY - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    assert all(t["inicio"] == t["fin"] for t in tramos)
    assert tramos[0]["saldo_cierre"] == "110.00"  # lo anterior a la ventana entra en el saldo de partida
    assert (tramos[-3]["entro"], tramos[-3]["saldo_cierre"]) == ("5.00", "115.00")
    assert (tramos[-1]["salio"], tramos[-1]["saldo_cierre"]) == ("3.00", "112.00")
    assert r["saldo"] == saldo(client, d, a) == "112.00"


def test_por_semana_de_lunes_a_domingo(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    _crear_dias_atras(a, 40)
    lunes = HOY - timedelta(days=HOY.weekday())
    mov(client, d, a, "depositos", monto="7", fecha=(lunes - timedelta(days=1)).isoformat())  # domingo: semana pasada
    mov(client, d, a, "depositos", monto="2", fecha=lunes.isoformat())  # lunes: esta semana
    tramos = _resumen(client, d, a, agrupar="semana", cantidad=4)["tramos"]
    assert [t["inicio"] for t in tramos] == [(lunes - timedelta(weeks=i)).isoformat() for i in (3, 2, 1, 0)]
    assert all(date.fromisoformat(t["inicio"]).weekday() == 0 for t in tramos)
    assert all(date.fromisoformat(t["fin"]) - date.fromisoformat(t["inicio"]) == timedelta(days=6) for t in tramos)
    assert (tramos[-2]["entro"], tramos[-2]["saldo_cierre"]) == ("7.00", "7.00")
    assert (tramos[-1]["entro"], tramos[-1]["saldo_cierre"]) == ("2.00", "9.00")


def test_por_anio_desde_que_existe_la_cuenta(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="1")["id"]
    hace_un_anio = HOY.replace(year=HOY.year - 1, day=min(HOY.day, 28))
    mov(client, d, a, "depositos", monto="4", fecha=hace_un_anio.isoformat())  # extiende el inicio al año pasado
    mov(client, d, a, "retiros", monto="2", fecha=HOY.isoformat())
    r = _resumen(client, d, a, agrupar="anio", cantidad=20)
    assert [(t["inicio"], t["fin"]) for t in r["tramos"]] == [
        (f"{HOY.year - 1}-01-01", f"{HOY.year - 1}-12-31"), (f"{HOY.year}-01-01", f"{HOY.year}-12-31")]
    assert [t["saldo_cierre"] for t in r["tramos"]] == ["5.00", "3.00"]
    assert r["saldo"] == saldo(client, d, a)


def test_mes_por_defecto_y_tope_de_cada_agrupacion(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    r = _resumen(client, d, a)
    assert r["agrupar"] == "mes" and len(r["tramos"]) == 1  # por defecto 6 meses, pero la cuenta es de este mes
    for agrupar, tope in (("dia", 31), ("semana", 26), ("mes", 24), ("anio", 20)):
        _resumen(client, d, a, agrupar=agrupar, cantidad=tope)
        _resumen(client, d, a, expect=422, agrupar=agrupar, cantidad=tope + 1)
    _resumen(client, d, a, expect=422, cantidad=0)
    _resumen(client, d, a, expect=422, agrupar="hora")
