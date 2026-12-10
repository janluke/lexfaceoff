export interface Env {
  DUEL_ROOM: DurableObjectNamespace;
  /** Origini web ammesse, separate da virgola, o "*". */
  ALLOWED_ORIGINS: string;
}
