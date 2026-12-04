"""Cuentas - VARIOS movimientos en una sola carga (POST /api/cuentas/{id}/varios).

Depositos, retiros y traspasos de UNA cuenta, en una transaccion: se guardan TODOS o NINGUNO. Mismas reglas que
registrar de a uno. Los ajustes no entran. Reenviar la misma carga (mismo uuid_cliente) no duplica nada.
"""
from datetime import timedelta
from uuid import uuid4

from app.modulos.periodos.calculo import hoy_la_paz
from tests.util_cuentas import cuenta, mov, mundo, saldo

HOY = hoy_la_paz()
AYER = (HOY - timedelta(days=1)).isoformat()
MANANA = (HOY + timedelta(days=1)).isoformat()


def _varios(client, h, cuenta_id, filas, expect=201, uuid=None):
    cuerpo = {"filas": filas}
    if uuid:
        cuerpo["uuid_cliente"] = uuid
    r = client.post(f"/api/cuentas/{cuenta_id}/varios", headers=h, json=cuerpo)
    assert r.status_code == expect, r.text
    return r.json()


def _movs(client, h, cuenta_id):
    r = client.get(f"/api/cuentas/{cuenta_id}/movimientos", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


# ------------------------------------------------------------------ camino normal
def test_registra_depositos_retiros_y_traspasos_en_orden_con_saldo_corriendo(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="100")["id"]
    b = cuenta(client, d, nombre="Destino")["id"]
    r = _varios(client, d, a, [
        {"tipo": "deposito", "monto": "50", "fecha": AYER, "nota": "sueldo"},
        {"tipo": "retiro", "monto": "30.50", "fecha": AYER},
        {"tipo": "traspaso", "monto": "20", "cuenta_destino_id": b, "fecha": AYER},
    ])
    movs = r["movimientos"]
    assert [x["tipo"] for x in movs] == ["deposito", "retiro", "traspaso"]
    assert [x["saldo_resultante"] for x in movs] == ["150.00", "119.50", "99.50"]
    assert [x["efecto"] for x in movs] == ["50.00", "-30.50", "-20.00"]
    assert movs[0]["nota"] == "sueldo" and movs[2]["cuenta_destino_id"] == b
    assert r["saldo"] == "99.50" and r["deja_saldo_negativo"] is False
    assert saldo(client, d, a) == "99.50" and saldo(client, d, b) == "20.00"
    assert len(_movs(client, d, a)) == 3


def test_cada_movimiento_queda_suelto_con_su_historial(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    r = _varios(client, d, a, [{"tipo": "deposito", "monto": "5"}, {"tipo": "retiro", "monto": "3"}])
    for x in r["movimientos"]:
        h = client.get(f"/api/historial?entidad=cuenta_mov&entidad_id={x['id']}", headers=d).json()["items"]
        assert [e["accion"] for e in h] == ["crear"]
    # se anula uno solo: el otro sigue contando
    dep = r["movimientos"][0]
    assert client.post(f"/api/cuentas/movimientos/{dep['id']}/anular", headers=d, json={}).status_code == 200
    assert saldo(client, d, a) == "7.00"


def test_sin_fecha_es_hoy_con_la_hora_actual_y_la_persona_se_guarda(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    r = _varios(client, d, a, [
        {"tipo": "deposito", "monto": "1", "persona_tipo": "miembro", "persona_usuario_id": m.uid["otro"]},
        {"tipo": "deposito", "monto": "2", "persona_tipo": "otra", "persona_nombre": "Juan"},
        {"tipo": "deposito", "monto": "3", "fecha": AYER, "hora": "08:15"},
    ])
    x = r["movimientos"]
    assert x[0]["fecha"] == HOY.isoformat() and x[0]["hora"] is not None
    assert x[0]["persona_tipo"] == "miembro" and x[0]["persona_usuario_id"] == m.uid["otro"]
    assert x[1]["persona_nombre"] == "Juan"
    assert (x[2]["fecha"], x[2]["hora"]) == (AYER, "08:15")


def test_puede_dejar_la_cuenta_en_negativo_y_lo_avisa(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    r = _varios(client, d, a, [{"tipo": "retiro", "monto": "8"}, {"tipo": "retiro", "monto": "5"}])
    assert [x["deja_saldo_negativo"] for x in r["movimientos"]] == [False, True]
    assert r["saldo"] == "-3.00" and r["deja_saldo_negativo"] is True


def test_el_encargado_tambien_registra_varios(client):
    m = mundo(client)
    a = cuenta(client, m.h["dueno"], visibilidad="solo_yo", encargado_id=m.uid["otro"])["id"]
    r = _varios(client, m.h["otro"], a, [{"tipo": "deposito", "monto": "4"}])
    assert r["movimientos"][0]["usuario_id"] == m.uid["otro"]


# ------------------------------------------------------------------ todo o nada
def test_una_fila_mala_no_guarda_ninguna_y_dice_cuales(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="100")["id"]
    r = _varios(client, d, a, [
        {"tipo": "deposito", "monto": "50"},
        {"tipo": "deposito", "monto": "0"},
        {"tipo": "retiro", "monto": "1", "fecha": MANANA},
        {"tipo": "deposito", "monto": "1.234"},
    ], expect=422)
    det = r["detail"]
    assert "No se guardó nada" in det["mensaje"] and "3 filas" in det["mensaje"]
    assert [e["fila"] for e in det["filas"]] == [1, 2, 3]
    assert all(e["detalle"] for e in det["filas"])
    assert _movs(client, d, a) == [] and saldo(client, d, a) == "100.00"


def test_errores_de_traspaso_por_fila(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    usd = cuenta(client, d, nombre="Dolares", moneda="USD")["id"]
    ajena = cuenta(client, m.h["otro"], nombre="DeOtro", visibilidad="familia")["id"]
    oculta = cuenta(client, m.h["otro"], nombre="Oculta", visibilidad="solo_yo")["id"]
    r = _varios(client, d, a, [
        {"tipo": "traspaso", "monto": "1"},  # sin destino
        {"tipo": "traspaso", "monto": "1", "cuenta_destino_id": a},  # a si misma
        {"tipo": "traspaso", "monto": "1", "cuenta_destino_id": usd},  # otra moneda
        {"tipo": "traspaso", "monto": "1", "cuenta_destino_id": ajena},  # la ve pero no puede registrar
        {"tipo": "traspaso", "monto": "1", "cuenta_destino_id": oculta},  # no la ve: 404 sin revelar nada
        {"tipo": "deposito", "monto": "1", "cuenta_destino_id": usd},  # destino en algo que no es traspaso
        {"tipo": "deposito", "monto": "1", "comision": "0.1"},  # comision fuera de un retiro
        {"tipo": "retiro", "monto": "1", "comision": "0.1"},  # comision en cuenta no cripto
    ], expect=422)
    por_fila = {e["fila"]: e["detalle"] for e in r["detail"]["filas"]}
    assert set(por_fila) == set(range(8))
    assert "destino" in por_fila[0]
    assert "distintas" in por_fila[1]
    assert "misma moneda" in por_fila[2]
    assert "dueño o el encargado" in por_fila[3]
    assert por_fila[4] == "Cuenta no encontrada" and "Oculta" not in str(r)
    assert "cripto" in por_fila[7]
    assert _movs(client, d, a) == []


def test_destino_anulado_es_error_de_la_fila(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    b = cuenta(client, d, nombre="Vieja")["id"]
    assert client.post(f"/api/cuentas/{b}/anular", headers=d, json={}).status_code == 200
    r = _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}, {"tipo": "traspaso", "monto": "1", "cuenta_destino_id": b}], expect=422)
    assert [e["fila"] for e in r["detail"]["filas"]] == [1] and "anulada" in r["detail"]["filas"][0]["detalle"]


# ------------------------------------------------------------------ cuenta, permisos y forma
def test_cuenta_que_no_ves_404_y_sin_permiso_403(client):
    m = mundo(client)
    oculta = cuenta(client, m.h["dueno"], visibilidad="solo_yo")["id"]
    visible = cuenta(client, m.h["dueno"], nombre="Visible", visibilidad="familia")["id"]
    fila = [{"tipo": "deposito", "monto": "1"}]
    _varios(client, m.h["otro"], oculta, fila, expect=404)
    _varios(client, m.h["ajeno"], visible, fila, expect=404)
    _varios(client, m.h["otro"], visible, fila, expect=403)
    _varios(client, m.h["admin"], visible, fila, expect=403)  # el admin no es excepcion
    assert _movs(client, m.h["dueno"], visible) == []


def test_cuenta_anulada_400(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    client.post(f"/api/cuentas/{a}/anular", headers=d, json={})
    _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}], expect=400)


def test_limites_de_filas_y_sin_ajustes(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    _varios(client, d, a, [], expect=422)
    _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}] * 31, expect=422)
    _varios(client, d, a, [{"tipo": "ajuste", "monto": "1"}], expect=422)
    r = _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}] * 30)
    assert len(r["movimientos"]) == 30 and r["saldo"] == "30.00"


# ------------------------------------------------------------------ idempotencia
def test_reenviar_la_misma_carga_no_duplica(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    u = str(uuid4())
    filas = [{"tipo": "deposito", "monto": "5"}, {"tipo": "retiro", "monto": "2"}]
    primera = _varios(client, d, a, filas, uuid=u)
    segunda = _varios(client, d, a, filas, uuid=u, expect=200)
    assert [x["id"] for x in segunda["movimientos"]] == [x["id"] for x in primera["movimientos"]]
    assert segunda["saldo"] == "13.00" and len(_movs(client, d, a)) == 2
    # otra carga distinta con el mismo identificador: conflicto, no se mezcla
    _varios(client, d, a, filas[:1], uuid=u, expect=409)


def test_una_carga_fallida_se_puede_corregir_y_reenviar_con_el_mismo_uuid(client):
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d)["id"]
    u = str(uuid4())
    _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}, {"tipo": "deposito", "monto": "-1"}], uuid=u, expect=422)
    r = _varios(client, d, a, [{"tipo": "deposito", "monto": "1"}, {"tipo": "deposito", "monto": "2"}], uuid=u)
    assert r["saldo"] == "3.00"


def test_el_registro_de_uno_sigue_igual(client):
    """La reorganizacion interna no cambia los endpoints de siempre."""
    m = mundo(client)
    d = m.h["dueno"]
    a = cuenta(client, d, saldo_inicial="10")["id"]
    assert mov(client, d, a, "depositos", monto="5")["saldo_resultante"] == "15.00"
    assert mov(client, d, a, "retiros", monto="1", comision="0.1", expect=422)
