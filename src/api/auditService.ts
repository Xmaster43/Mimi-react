import { api } from "./axiosClient";
import { API_AUDIT, API_KAFKA_ADMIN } from "../config/api";
import type {
  AuditEvent,
  ConsumerGroupInfo,
  MetricasStreaming,
  TopicInfo,
  TopicRequest,
} from "../interfaces/Kafka";

// ============ KafkaAdminController (/api/kafka-admin) ============

// GET /metrics -> métricas en vivo del grupo analytics-metrics-group
export const getMetricasStreaming = async (): Promise<MetricasStreaming> => {
  const res = await api.get(`${API_KAFKA_ADMIN}/metrics`);
  return res.data;
};

// GET /topics
export const getTopicos = async (): Promise<TopicInfo[]> => {
  const res = await api.get(`${API_KAFKA_ADMIN}/topics`);
  return res.data;
};

// POST /topics
export const crearTopico = async (payload: TopicRequest): Promise<{ message: string }> => {
  const res = await api.post(`${API_KAFKA_ADMIN}/topics`, payload);
  return res.data;
};

// PUT /topics/{name}/config?retentionMs=&cleanupPolicy=
export const actualizarConfigTopico = async (
  name: string,
  retentionMs: string,
  cleanupPolicy: string
): Promise<{ message: string }> => {
  const res = await api.put(
    `${API_KAFKA_ADMIN}/topics/${encodeURIComponent(name)}/config`,
    null,
    { params: { retentionMs, cleanupPolicy } }
  );
  return res.data;
};

// DELETE /topics/{name}
export const eliminarTopico = async (name: string): Promise<{ message: string }> => {
  const res = await api.delete(`${API_KAFKA_ADMIN}/topics/${encodeURIComponent(name)}`);
  return res.data;
};

// GET /consumer-groups
export const getConsumerGroups = async (): Promise<ConsumerGroupInfo[]> => {
  const res = await api.get(`${API_KAFKA_ADMIN}/consumer-groups`);
  return res.data;
};

// ============ AuditController (/api/audit) ============

// GET /events?topic=&sourceService=
export const getEventosAuditoria = async (filtros?: {
  topic?: string;
  sourceService?: string;
}): Promise<AuditEvent[]> => {
  const params: Record<string, string> = {};
  if (filtros?.topic) params.topic = filtros.topic;
  if (filtros?.sourceService) params.sourceService = filtros.sourceService;
  const res = await api.get(`${API_AUDIT}/events`, { params });
  return res.data;
};