import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import type {
  AuditEvent,
  ConsumerGroupInfo,
  MetricasStreaming,
  TopicInfo,
  TopicRequest,
} from "../interfaces/Kafka";
import {
  crearTopico,
  eliminarTopico,
  getConsumerGroups,
  getEventosAuditoria,
  getMetricasStreaming,
  getTopicos,
} from "../api/auditService";

const ROSADO = "#d63384";
const INTERVALO_MS = 5000;
const MAX_FILAS_AUDITORIA = 50;

// Jackson puede mandar fechas como ISO string o como arreglo [yyyy,MM,dd,HH,mm,ss,nanos]
type FechaApi = string | number[] | null | undefined;

function aDate(valor: FechaApi): Date | null {
  if (!valor) return null;
  if (Array.isArray(valor)) {
    const [y, mo, d, h = 0, mi = 0, s = 0, ns = 0] = valor;
    return new Date(y, mo - 1, d, h, mi, s, Math.floor(ns / 1e6));
  }
  const fecha = new Date(valor);
  return isNaN(fecha.getTime()) ? null : fecha;
}

function formatoFecha(valor: FechaApi): string {
  const f = aDate(valor);
  return f ? f.toLocaleString("es-CL") : "—";
}

function haceCuanto(valor: FechaApi): string {
  const f = aDate(valor);
  if (!f) return "sin eventos aún";
  const seg = Math.max(0, Math.round((Date.now() - f.getTime()) / 1000));
  if (seg < 60) return `hace ${seg}s`;
  if (seg < 3600) return `hace ${Math.floor(seg / 60)} min`;
  if (seg < 86400) return `hace ${Math.floor(seg / 3600)} h`;
  return `hace ${Math.floor(seg / 86400)} d`;
}

function mensajeError(e: unknown): string {
  const err = e as { response?: { data?: { message?: string } }; message?: string };
  return err?.response?.data?.message ?? err?.message ?? "Error desconocido";
}

function colorEstadoGrupo(state: string): string {
  switch (state?.toUpperCase()) {
    case "STABLE":
      return "bg-success";
    case "EMPTY":
      return "bg-secondary";
    case "DEAD":
      return "bg-danger";
    default:
      return "bg-warning text-dark"; // PREPARING_REBALANCE, COMPLETING_REBALANCE, UNKNOWN
  }
}

// ---------- Subcomponentes ----------

function Kpi({ titulo, valor, detalle, icono }: { titulo: string; valor: string | number; detalle?: string; icono: string }) {
  return (
    <div className="col-6 col-md-3">
      <div className="card h-100 shadow-sm border-0" style={{ borderRadius: 12 }}>
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-start">
            <span className="text-muted small">{titulo}</span>
            <i className={`bi ${icono}`} style={{ color: ROSADO, fontSize: "1.2rem" }}></i>
          </div>
          <div className="fs-3 fw-bold mt-1" data-testid={`kpi-${titulo}`}>{valor}</div>
          {detalle && <div className="small text-muted">{detalle}</div>}
        </div>
      </div>
    </div>
  );
}

function Desglose({ titulo, datos }: { titulo: string; datos: Record<string, number> }) {
  const filas = Object.entries(datos ?? {}).sort((a, b) => b[1] - a[1]);
  const max = filas.length ? filas[0][1] : 0;

  return (
    <div className="col-12 col-md-4">
      <div className="card h-100 shadow-sm border-0" style={{ borderRadius: 12 }}>
        <div className="card-body">
          <h6 className="fw-bold mb-3" style={{ color: ROSADO }}>{titulo}</h6>
          {filas.length === 0 && <p className="text-muted small mb-0">Sin datos todavía.</p>}
          {filas.map(([clave, valor]) => (
            <div key={clave} className="mb-2">
              <div className="d-flex justify-content-between small">
                <span className="text-truncate me-2" title={clave}>{clave}</span>
                <span className="fw-semibold">{valor}</span>
              </div>
              <div className="progress" style={{ height: 8 }}>
                <div
                  className="progress-bar"
                  role="progressbar"
                  style={{ width: `${max ? (valor / max) * 100 : 0}%`, backgroundColor: ROSADO }}
                  aria-valuenow={valor}
                  aria-valuemin={0}
                  aria-valuemax={max}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- Página ----------

const TOPICO_VACIO: TopicRequest = {
  name: "",
  partitions: 2,
  replicationFactor: 1,
  retentionMs: "604800000",
  cleanupPolicy: "delete",
};

export default function MetricasKafka() {
  const navigate = useNavigate();

  const [metricas, setMetricas] = useState<MetricasStreaming | null>(null);
  const [topicos, setTopicos] = useState<TopicInfo[]>([]);
  const [grupos, setGrupos] = useState<ConsumerGroupInfo[]>([]);
  const [eventos, setEventos] = useState<AuditEvent[]>([]);

  const [errores, setErrores] = useState<Record<string, string>>({});
  const [cargando, setCargando] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [actualizadoEn, setActualizadoEn] = useState<Date | null>(null);

  const [filtroTopico, setFiltroTopico] = useState("");
  const [filtroServicio, setFiltroServicio] = useState("");
  const [payloadAbierto, setPayloadAbierto] = useState<number | null>(null);

  const [creando, setCreando] = useState(false);
  const [nuevoTopico, setNuevoTopico] = useState<TopicRequest>(TOPICO_VACIO);

  // Métricas en vivo + tópicos + consumer groups (se refresca cada 5s)
  const cargarEnVivo = useCallback(async () => {
    const [m, t, g] = await Promise.allSettled([getMetricasStreaming(), getTopicos(), getConsumerGroups()]);
    const nuevosErrores: Record<string, string> = {};

    if (m.status === "fulfilled") setMetricas(m.value);
    else nuevosErrores.metricas = mensajeError(m.reason);

    if (t.status === "fulfilled") setTopicos(t.value);
    else nuevosErrores.topicos = mensajeError(t.reason);

    if (g.status === "fulfilled") setGrupos(g.value);
    else nuevosErrores.grupos = mensajeError(g.reason);

    setErrores((prev) => ({ auditoria: prev.auditoria, ...nuevosErrores }));
    setActualizadoEn(new Date());
    setCargando(false);
  }, []);

  // Eventos persistidos en MySQL (bajo demanda, es la consulta más pesada)
  const cargarAuditoria = useCallback(async () => {
    try {
      const data = await getEventosAuditoria({ topic: filtroTopico, sourceService: filtroServicio });
      setEventos(data);
      setErrores((prev) => ({ ...prev, auditoria: "" }));
    } catch (e) {
      setErrores((prev) => ({ ...prev, auditoria: mensajeError(e) }));
    }
  }, [filtroTopico, filtroServicio]);

  useEffect(() => {
    cargarEnVivo();
  }, [cargarEnVivo]);

  useEffect(() => {
    cargarAuditoria();
  }, [cargarAuditoria]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(cargarEnVivo, INTERVALO_MS);
    return () => clearInterval(id);
  }, [autoRefresh, cargarEnVivo]);

  // Opciones de filtro a partir de lo que ya conocemos
  const opcionesTopico = useMemo(
    () => topicos.map((t) => t.name).filter((n) => !n.startsWith("__")).sort(),
    [topicos]
  );
  const opcionesServicio = useMemo(
    () => Object.keys(metricas?.porServicio ?? {}).sort(),
    [metricas]
  );

  const topicosVisibles = topicos
    .filter((t) => !t.name.startsWith("__")) // oculta internos (__consumer_offsets)
    .sort((a, b) => a.name.localeCompare(b.name));

  const handleCrearTopico = async () => {
    if (!nuevoTopico.name.trim()) return;
    try {
      await crearTopico({ ...nuevoTopico, name: nuevoTopico.name.trim() });
      setCreando(false);
      setNuevoTopico(TOPICO_VACIO);
      cargarEnVivo();
    } catch (e) {
      window.alert(`No se pudo crear el tópico: ${mensajeError(e)}`);
    }
  };

  const handleEliminarTopico = async (name: string) => {
    if (!window.confirm(`¿Eliminar el tópico "${name}"? Se pierden todos sus mensajes.`)) return;
    try {
      await eliminarTopico(name);
      cargarEnVivo();
    } catch (e) {
      window.alert(`No se pudo eliminar el tópico: ${mensajeError(e)}`);
    }
  };

  return (
    <div className="home-fondo d-flex justify-content-center align-items-start py-5">
      <div className="cajita-fondo2 shadow-lg p-4 p-md-5" style={{ maxWidth: 1200 }}>

        {/* ===== Encabezado ===== */}
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
          <div>
            <h1 className="fw-bold mb-0" style={{ color: ROSADO }}>Métricas de Kafka</h1>
            <small className="text-muted">
              AuditService · {actualizadoEn ? `actualizado ${actualizadoEn.toLocaleTimeString("es-CL")}` : "cargando…"}
            </small>
          </div>
          <div className="d-flex flex-wrap gap-2 align-items-center">
            <div className="form-check form-switch mb-0">
              <input
                className="form-check-input"
                type="checkbox"
                id="autoRefresh"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              <label className="form-check-label small" htmlFor="autoRefresh">
                En vivo (cada {INTERVALO_MS / 1000}s)
              </label>
            </div>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => { cargarEnVivo(); cargarAuditoria(); }}>
              <i className="bi bi-arrow-clockwise"></i> Actualizar
            </button>
            <button className="btn botonRosado btn-sm" onClick={() => navigate("/admin")}>
              <i className="bi bi-arrow-left"></i> Volver al panel
            </button>
          </div>
        </div>

        {errores.metricas && (
          <div className="alert alert-warning py-2">
            No se pudo conectar con AuditService ({errores.metricas}). ¿Está corriendo en el puerto 8090 y Kafka levantado?
          </div>
        )}

        {cargando ? (
          <div className="text-center py-5">
            <div className="spinner-border" style={{ color: ROSADO }} role="status"></div>
          </div>
        ) : (
          <>
            {/* ===== KPIs ===== */}
            <div className="row g-3 mb-4">
              <Kpi
                titulo="Eventos procesados"
                valor={metricas?.totalEventos ?? 0}
                detalle={metricas ? `desde ${formatoFecha(metricas.desde)}` : undefined}
                icono="bi-lightning-charge-fill"
              />
              <Kpi
                titulo="Último evento"
                valor={haceCuanto(metricas?.ultimoEventoEn)}
                detalle={metricas?.ultimoEventoEn ? formatoFecha(metricas.ultimoEventoEn) : undefined}
                icono="bi-clock-history"
              />
              <Kpi titulo="Tópicos" valor={topicosVisibles.length} detalle="sin contar internos" icono="bi-collection" />
              <Kpi
                titulo="Consumer groups"
                valor={grupos.length}
                detalle={`${grupos.filter((g) => g.state?.toUpperCase() === "STABLE").length} estables`}
                icono="bi-people-fill"
              />
            </div>

            {/* ===== Desgloses ===== */}
            <div className="row g-3 mb-4">
              <Desglose titulo="Por servicio de origen" datos={metricas?.porServicio ?? {}} />
              <Desglose titulo="Por tipo de evento" datos={metricas?.porTipoEvento ?? {}} />
              <Desglose titulo="Por tópico" datos={metricas?.porTopico ?? {}} />
            </div>
            <p className="small text-muted mt-n2 mb-4">
              <i className="bi bi-info-circle"></i> Estos contadores viven en memoria del grupo{" "}
              <code>analytics-metrics-group</code> y se reinician cuando se reinicia AuditService.
            </p>

            {/* ===== Últimos eventos en vivo ===== */}
            <h4 className="fw-bold mb-2" style={{ color: ROSADO }}>Últimos eventos (en vivo)</h4>
            <div className="table-responsive mb-4">
              <table className="table table-sm table-hover align-middle bg-white">
                <thead className="table-light">
                  <tr><th>Hora</th><th>Servicio</th><th>Tipo</th><th>Tópico</th></tr>
                </thead>
                <tbody>
                  {(metricas?.ultimosEventos ?? []).length === 0 && (
                    <tr><td colSpan={4} className="text-muted text-center">Aún no llegan eventos.</td></tr>
                  )}
                  {(metricas?.ultimosEventos ?? []).map((ev, i) => (
                    <tr key={`${ev.recibidoEn}-${i}`}>
                      <td className="text-nowrap">{formatoFecha(ev.recibidoEn)}</td>
                      <td><span className="badge bg-light text-dark border">{ev.servicio}</span></td>
                      <td>{ev.tipoEvento}</td>
                      <td><code>{ev.topico}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="row g-4 mb-4">
              {/* ===== Tópicos ===== */}
              <div className="col-12 col-lg-7">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h4 className="fw-bold mb-0" style={{ color: ROSADO }}>Tópicos</h4>
                  <button className="btn botonRosado btn-sm" onClick={() => setCreando(true)}>+ Crear tópico</button>
                </div>
                {errores.topicos && <div className="alert alert-danger py-1 small">{errores.topicos}</div>}
                <table className="table table-sm align-middle bg-white">
                  <thead className="table-light">
                    <tr><th>Nombre</th><th className="text-center">Particiones</th><th className="text-center">Réplicas</th><th></th></tr>
                  </thead>
                  <tbody>
                    {topicosVisibles.map((t) => (
                      <tr key={t.name}>
                        <td>
                          <code>{t.name}</code>
                          {t.name.endsWith("-dlt") && <span className="badge bg-danger-subtle text-danger ms-2">DLT</span>}
                        </td>
                        <td className="text-center">{t.partitions}</td>
                        <td className="text-center">{t.replicas}</td>
                        <td className="text-end">
                          <button
                            className="btn btn-sm btn-outline-danger"
                            title="Eliminar tópico"
                            onClick={() => handleEliminarTopico(t.name)}
                          >
                            <i className="bi bi-trash"></i>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* ===== Consumer groups ===== */}
              <div className="col-12 col-lg-5">
                <h4 className="fw-bold mb-2" style={{ color: ROSADO }}>Consumer groups</h4>
                {errores.grupos && <div className="alert alert-danger py-1 small">{errores.grupos}</div>}
                <table className="table table-sm align-middle bg-white">
                  <thead className="table-light">
                    <tr><th>Grupo</th><th>Estado</th><th className="text-center">Miembros</th></tr>
                  </thead>
                  <tbody>
                    {grupos.length === 0 && (
                      <tr><td colSpan={3} className="text-muted text-center">Sin consumer groups.</td></tr>
                    )}
                    {grupos.map((g) => (
                      <tr key={g.groupId}>
                        <td><code>{g.groupId}</code></td>
                        <td><span className={`badge ${colorEstadoGrupo(g.state)}`}>{g.state}</span></td>
                        <td className="text-center">{g.members}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ===== Auditoría persistida ===== */}
            <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-2">
              <div>
                <h4 className="fw-bold mb-0" style={{ color: ROSADO }}>Registro de auditoría</h4>
                <small className="text-muted">
                  Eventos guardados en MySQL por <code>audit-service-group</code> · {eventos.length} en total
                  {eventos.length > MAX_FILAS_AUDITORIA && ` (mostrando los ${MAX_FILAS_AUDITORIA} más recientes)`}
                </small>
              </div>
              <div className="d-flex gap-2">
                <select
                  className="form-select form-select-sm"
                  aria-label="Filtrar por tópico"
                  value={filtroTopico}
                  onChange={(e) => setFiltroTopico(e.target.value)}
                >
                  <option value="">Todos los tópicos</option>
                  {opcionesTopico.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <select
                  className="form-select form-select-sm"
                  aria-label="Filtrar por servicio"
                  value={filtroServicio}
                  onChange={(e) => setFiltroServicio(e.target.value)}
                >
                  <option value="">Todos los servicios</option>
                  {opcionesServicio.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
            {errores.auditoria && <div className="alert alert-danger py-1 small">{errores.auditoria}</div>}
            <div className="table-responsive">
              <table className="table table-sm table-hover align-middle bg-white">
                <thead className="table-light">
                  <tr><th>Recibido</th><th>Servicio</th><th>Tipo</th><th>Entidad</th><th>Tópico</th><th className="text-end">Offset</th><th></th></tr>
                </thead>
                <tbody>
                  {eventos.length === 0 && (
                    <tr><td colSpan={7} className="text-muted text-center">No hay eventos con estos filtros.</td></tr>
                  )}
                  {eventos.slice(0, MAX_FILAS_AUDITORIA).map((ev) => (
                    <FilaAuditoria
                      key={ev.id}
                      ev={ev}
                      abierto={payloadAbierto === ev.id}
                      onToggle={() => setPayloadAbierto(payloadAbierto === ev.id ? null : ev.id)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* ===== Modal crear tópico ===== */}
      {creando && (
        <div className="modal-bg">
          <div className="modal-card">
            <h4>Crear tópico</h4>

            <label className="modal-label">Nombre</label>
            <input
              className="form-control mb-2"
              placeholder="mimii.nuevo.eventos"
              value={nuevoTopico.name}
              onChange={(e) => setNuevoTopico({ ...nuevoTopico, name: e.target.value })}
            />

            <div className="row g-2">
              <div className="col">
                <label className="modal-label">Particiones</label>
                <input
                  type="number" min={1}
                  className="form-control mb-2"
                  value={nuevoTopico.partitions}
                  onChange={(e) => setNuevoTopico({ ...nuevoTopico, partitions: Number(e.target.value) })}
                />
              </div>
              <div className="col">
                <label className="modal-label">Réplicas</label>
                <input
                  type="number" min={1}
                  className="form-control mb-2"
                  value={nuevoTopico.replicationFactor}
                  onChange={(e) => setNuevoTopico({ ...nuevoTopico, replicationFactor: Number(e.target.value) })}
                />
              </div>
            </div>

            <label className="modal-label">Retención</label>
            <select
              className="form-select mb-2"
              value={nuevoTopico.retentionMs}
              onChange={(e) => setNuevoTopico({ ...nuevoTopico, retentionMs: e.target.value })}
            >
              <option value="86400000">1 día</option>
              <option value="604800000">7 días</option>
              <option value="1209600000">14 días</option>
              <option value="2592000000">30 días</option>
            </select>

            <label className="modal-label">Cleanup policy</label>
            <select
              className="form-select"
              value={nuevoTopico.cleanupPolicy}
              onChange={(e) => setNuevoTopico({ ...nuevoTopico, cleanupPolicy: e.target.value as TopicRequest["cleanupPolicy"] })}
            >
              <option value="delete">delete</option>
              <option value="compact">compact</option>
            </select>

            <div className="d-flex justify-content-end gap-2 mt-3">
              <button className="btn btn-secondary" onClick={() => setCreando(false)}>Cancelar</button>
              <button className="btn botonRosado" onClick={handleCrearTopico}>Crear</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FilaAuditoria({ ev, abierto, onToggle }: { ev: AuditEvent; abierto: boolean; onToggle: () => void }) {
  let payloadBonito = ev.payload ?? "";
  try {
    if (ev.payload) payloadBonito = JSON.stringify(JSON.parse(ev.payload), null, 2);
  } catch {
    /* payload no es JSON, se muestra tal cual */
  }

  return (
    <>
      <tr>
        <td className="text-nowrap small">{formatoFecha(ev.receivedAt)}</td>
        <td><span className="badge bg-light text-dark border">{ev.sourceService}</span></td>
        <td>{ev.eventType}</td>
        <td className="small">{ev.entityId ?? "—"}</td>
        <td><code className="small">{ev.topic}</code></td>
        <td className="text-end small">{ev.kafkaOffset}</td>
        <td className="text-end">
          {ev.payload && (
            <button className="btn btn-sm btn-link p-0" onClick={onToggle} style={{ color: ROSADO }}>
              {abierto ? "Ocultar" : "Payload"}
            </button>
          )}
        </td>
      </tr>
      {abierto && (
        <tr>
          <td colSpan={7} className="bg-light">
            <pre className="mb-0 small" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{payloadBonito}</pre>
          </td>
        </tr>
      )}
    </>
  );
}