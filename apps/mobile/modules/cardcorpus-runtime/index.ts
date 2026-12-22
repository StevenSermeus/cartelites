import { requireOptionalNativeModule } from 'expo';
export type ExecutionMode = 'cpu' | 'accelerated' | 'auto';
/** Diagnostic values describe provider selection, not guaranteed GPU/NPU placement. */
export type ExecutionDiagnostics = Record<string, unknown>;
export type TensorOutput = { name: string; shape: number[]; uri: string };
export type ImageTensorOptions = {
  width?: number;
  height?: number;
  gray?: boolean;
  detector?: boolean;
  mean?: number[];
  std?: number[];
  regions?: number[][];
  centerCrop?: boolean;
  preserveAspect?: boolean;
};
export type ImageTensor = {
  uri: string;
  shape: number[];
  width: number;
  height: number;
  gainX?: number;
  gainY?: number;
};
export type CardCorpusRuntime = {
  configureExecution(mode: ExecutionMode): Promise<void>;
  getExecutionDiagnostics(): Promise<ExecutionDiagnostics>;
  searchIndex(
    embeddingsUri: string,
    feature: number[],
    maskUri: string,
    top: number,
  ): Promise<Array<{ index: number; similarity: number }>>;
  /** Several queries in one pass over the index; absent from binaries built before warm-up support. */
  searchIndexBatch?(
    embeddingsUri: string,
    features: number[][],
    maskUri: string,
    top: number,
  ): Promise<Array<Array<{ index: number; similarity: number }>>>;
  preloadIndex?(embeddingsUri: string, dimensions: number): Promise<void>;
  /** Best CTC log-likelihood of each group of spellings over every strip of a reader output. */
  scoreCtcTargets?(
    logitsUri: string,
    shape: number[],
    charset: string,
    groups: string[][],
  ): Promise<number[]>;
  /** Rows at the given positions of one catalogue shard; an empty object marks a missing row. */
  readIndexRows?(shardUri: string, positions: number[]): Promise<Array<Record<string, unknown>>>;
  warmModel?(
    modelUri: string,
    shape: number[],
    inputName: string,
  ): Promise<{ model: string; cached: boolean; warmMs?: number }>;
  releaseImageCache?(): Promise<void>;
  /** iOS only: the pack's compiled Core ML model for this exact shape; same file contract as runTensor. */
  runCoreMLTensor?(
    modelUri: string,
    inputUri: string,
    shape: number[],
    inputName: string,
  ): Promise<TensorOutput[]>;
  warmCoreMLModel?(
    modelUri: string,
    shape: number[],
    inputName: string,
  ): Promise<{ model: string; cached: boolean; warmMs?: number }>;
  getCoreMLDiagnostics?(): Promise<ExecutionDiagnostics>;
  coreMLAvailable?: boolean;
  releaseMemory?(): Promise<void>;
  runTensor(
    modelUri: string,
    inputUri: string,
    shape: number[],
    inputName: string,
  ): Promise<TensorOutput[]>;
  prepareImageTensor(uri: string, options: ImageTensorOptions): Promise<ImageTensor>;
  warpImage(
    uri: string,
    corners: number[][],
    width: number,
    height: number,
  ): Promise<{ uri: string; width: number; height: number }>;
};
export default requireOptionalNativeModule<CardCorpusRuntime>('CardCorpusRuntime');
