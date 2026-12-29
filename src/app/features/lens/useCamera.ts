/**
 * The live camera, with the browser quirks handled in one place:
 *  - the permission prompt only ever appears after a tap (`start()`); if the learner already
 *    allowed the camera, it starts by itself on later visits;
 *  - the rear camera is preferred, any camera is accepted;
 *  - iOS needs `playsinline` + `muted` on the <video>, ends the stream when the app goes to
 *    the background, and reports new frame sizes after a rotation — so the stream is released
 *    when the page is hidden and restarted when it comes back, and frames are measured when
 *    they are grabbed, not when the camera starts;
 *  - the stream is always stopped when the screen is left, so the camera light goes off.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export type CameraStatus = 'idle' | 'starting' | 'live' | 'denied' | 'unavailable';
export type CameraUnavailable = 'unsupported' | 'no-camera' | 'in-use';

export interface Camera {
  status: CameraStatus;
  /** Why there is no camera, when `status` is 'unavailable'. */
  reason: CameraUnavailable | null;
  /** Attach to a <video playsInline muted autoPlay>. */
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Ask for the camera. Call from a tap. */
  start(): Promise<void>;
  stop(): void;
}

const PREFERRED: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
};

function hasCameraApi(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

function failureOf(error: unknown): { status: CameraStatus; reason: CameraUnavailable | null } {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return { status: 'denied', reason: null };
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return { status: 'unavailable', reason: 'no-camera' };
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return { status: 'unavailable', reason: 'in-use' };
  return { status: 'unavailable', reason: 'unsupported' };
}

export function useCamera(options: { enabled?: boolean } = {}): Camera {
  const enabled = options.enabled ?? true;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const attempt = useRef(0);
  const resumeOnReturn = useRef(false);
  const [state, setState] = useState<{ status: CameraStatus; reason: CameraUnavailable | null }>(() =>
    hasCameraApi() ? { status: 'idle', reason: null } : { status: 'unavailable', reason: 'unsupported' },
  );

  const release = useCallback(() => {
    attempt.current++;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) for (const track of stream.getTracks()) track.stop();
    const video = videoRef.current;
    if (video) video.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    resumeOnReturn.current = false;
    release();
    setState((current) => (current.status === 'live' || current.status === 'starting' ? { status: 'idle', reason: null } : current));
  }, [release]);

  const start = useCallback(async () => {
    if (!hasCameraApi()) {
      setState({ status: 'unavailable', reason: 'unsupported' });
      return;
    }
    release();
    const id = attempt.current;
    setState({ status: 'starting', reason: null });
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(PREFERRED);
      } catch (error) {
        // A device that cannot meet the preferred size or facing still has a camera: take any.
        if (!(error instanceof Error) || (error.name !== 'OverconstrainedError' && error.name !== 'NotFoundError')) throw error;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (id !== attempt.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      streamRef.current = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (streamRef.current !== stream) return;
          release();
          setState({ status: 'idle', reason: null });
        });
      }
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {
          // Autoplay can be refused until the next tap; the stream is attached and `autoPlay` retries.
        });
      }
      if (id === attempt.current) setState({ status: 'live', reason: null });
    } catch (error) {
      if (id === attempt.current) setState(failureOf(error));
    }
  }, [release]);

  // Already allowed on an earlier visit: no prompt will appear, so start straight away.
  useEffect(() => {
    if (!enabled || !hasCameraApi()) return;
    let live = true;
    const permissions = navigator.permissions;
    if (typeof permissions?.query !== 'function') return;
    permissions
      .query({ name: 'camera' as PermissionName })
      .then((result) => {
        if (live && result.state === 'granted') void start();
      })
      .catch(() => {
        // Safari does not know the 'camera' permission name: wait for a tap.
      });
    return () => {
      live = false;
    };
  }, [enabled, start]);

  // Leaving the screen (or the feature being switched off) always releases the camera.
  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);
  useEffect(() => release, [release]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (streamRef.current) {
          resumeOnReturn.current = true;
          release();
          setState({ status: 'idle', reason: null });
        }
      } else if (resumeOnReturn.current) {
        resumeOnReturn.current = false;
        void start();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [release, start]);

  return { status: state.status, reason: state.reason, videoRef, start, stop };
}
