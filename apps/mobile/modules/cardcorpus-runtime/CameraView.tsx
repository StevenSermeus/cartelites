import {
  forwardRef,
  useImperativeHandle,
  useRef,
  type ComponentType,
  type RefAttributes,
} from 'react';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { CameraView as ExpoCameraView } from 'expo-camera';
import { previewQuad, type PreviewQuad } from './liveQuad';

export type CardCorpusCameraRef = {
  takePictureAsync(): Promise<{ uri: string; width: number; height: number }>;
};
type NativeProps = ViewProps & {
  active: boolean;
  detectionEnabled: boolean;
  onCameraReady?: (event: NativeSyntheticEvent<Record<string, never>>) => void;
  onCameraError?: (event: NativeSyntheticEvent<{ message: string }>) => void;
  onDetection?: (event: NativeSyntheticEvent<{ corners: unknown }>) => void;
};
let NativeCamera: ComponentType<NativeProps & RefAttributes<CardCorpusCameraRef>> | null = null;
try {
  // Requiring an unregistered native view can fail later at mount, outside a JS try/catch.
  // Check its separate module first so older development builds retain a working camera.
  if (requireOptionalNativeModule('CardCorpusCamera'))
    NativeCamera = requireNativeView<NativeProps & RefAttributes<CardCorpusCameraRef>>(
      'CardCorpusCamera',
    );
} catch {
  /* Older builds use Expo's still camera without a live detection overlay. */
}
export const hasLiveCardDetection = NativeCamera !== null;
export type CardCorpusCameraProps = ViewProps & {
  active: boolean;
  detectionEnabled: boolean;
  onCameraReady?: () => void;
  onCameraError?: (message: string) => void;
  onDetection?: (corners: PreviewQuad | null) => void;
};
export const CardCorpusCameraView = forwardRef<CardCorpusCameraRef, CardCorpusCameraProps>(
  function CardCorpusCameraView(
    { active, detectionEnabled, onCameraReady, onCameraError, onDetection, ...viewProps },
    ref,
  ) {
    const nativeRef = useRef<CardCorpusCameraRef>(null);
    const fallbackRef = useRef<ExpoCameraView>(null);
    useImperativeHandle(
      ref,
      () => ({
        async takePictureAsync() {
          if (NativeCamera && nativeRef.current) return nativeRef.current.takePictureAsync();
          if (!NativeCamera && fallbackRef.current)
            return fallbackRef.current.takePictureAsync({ quality: 0.95 });
          throw new Error('La caméra n’est pas prête.');
        },
      }),
      [],
    );
    if (!active) return null;
    return NativeCamera ? (
      <NativeCamera
        {...viewProps}
        ref={nativeRef}
        active={active}
        detectionEnabled={detectionEnabled}
        onCameraReady={() => onCameraReady?.()}
        onCameraError={(event) => onCameraError?.(event.nativeEvent.message)}
        onDetection={(event) =>
          onDetection?.(detectionEnabled ? previewQuad(event.nativeEvent.corners) : null)
        }
      />
    ) : (
      <ExpoCameraView
        {...viewProps}
        ref={fallbackRef}
        facing="back"
        mode="picture"
        onCameraReady={onCameraReady}
        onMountError={(event) => onCameraError?.(event.message)}
      />
    );
  },
);
