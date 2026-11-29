// Tipos que reflejan los DTOs del AuditService (com.mimi.AuditService.dto / model)

export interface TopicInfo {
  name: string;
  partitions: number;
  replicas: number;
}

export interface TopicRequest {
  name: string;
  partitions: number;
  replicationFactor: number;
  retentionMs: string;
  cleanupPolicy: "delete" | "compact";
}

export interface ConsumerGroupInfo {
  groupId: string;
  state: string;
  members: number;
}

export interface EventoReciente {
  servicio: string;
  tipoEvento: string;
  topico: string;
  recibidoEn: string;
}

export interface MetricasStreaming {
  desde: string;
  totalEventos: number;
  porServicio: Record<string, number>;
  porTipoEvento: Record<string, number>;
  porTopico: Record<string, number>;
  ultimoEventoEn: string | null;
  ultimosEventos: EventoReciente[];
}

export interface AuditEvent {
  id: number;
  topic: string;
  kafkaOffset: number;
  eventId: string | null;
  sourceService: string;
  eventType: string;
  entityId: string | null;
  payload: string | null;
  eventTimestamp: string | null;
  receivedAt: string;
}