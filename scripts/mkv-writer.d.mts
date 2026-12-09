// Types for the test Matroska writer (mkv-writer.mjs).
export interface TrackSpec {
  number: number;
  type: 1 | 2 | 17;
  codec: string;
  private?: Uint8Array;
  width?: number;
  height?: number;
  displayWidth?: number;
  displayHeight?: number;
  rate?: number;
  channels?: number;
  name?: string;
  language?: string;
  isDefault?: boolean;
  forced?: boolean;
  defaultDuration?: number;
  strip?: Uint8Array;
  zlib?: boolean;
}
export interface BlockSpec {
  track: number;
  rel: number;
  key?: boolean;
  data?: Uint8Array;
  lace?: [1 | 2 | 3, Uint8Array[]];
  group?: { duration?: number; reference?: boolean };
}
export interface ClusterSpec {
  time: number;
  blocks: BlockSpec[];
  unknownSize?: boolean;
}
export interface MkvSpec {
  docType?: string;
  timecodeScale?: number;
  duration?: number;
  tracks: TrackSpec[];
  clusters: ClusterSpec[];
  cues?: boolean;
  editions?: { isDefault?: boolean; chapters: { ms: number; title: string; hidden?: boolean }[] }[];
}
export function writeMkv(spec: MkvSpec): Uint8Array;
export function concat(parts: (Uint8Array | number[])[]): Uint8Array;
